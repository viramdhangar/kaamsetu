import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import { StatusBar } from 'expo-status-bar';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert as NativeAlert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  TextInputProps,
  TextProps,
  View,
} from 'react-native';
import {
  BookingRequest,
  cancelBookingRequest,
  createBookingRequest,
  createListing,
  DemoSession,
  discover,
  getBookings,
  getDemoSession,
  getListingCapacity,
  getListingMatches,
  getMyListings,
  getWorkerCapacity,
  Listing,
  LocationPoint,
  respondToRequest,
} from './api';
import { dateAfter, distanceLabel, shortDate } from './format';
import { extractListingDetails } from './speech';
import { AppLanguage, translateText } from './i18n';

const LanguageContext = createContext<AppLanguage>('hi');
const currentLanguage = { value: 'hi' as AppLanguage };

function Text({ children, ...props }: TextProps) {
  const language = useContext(LanguageContext);
  const translated = React.Children.map(children, (child) => typeof child === 'string' ? translateText(child, language) : child);
  return <NativeText {...props}>{translated}</NativeText>;
}

function TextInput(props: TextInputProps) {
  const language = useContext(LanguageContext);
  return <NativeTextInput {...props}
    placeholder={props.placeholder ? translateText(props.placeholder, language) : undefined}
    accessibilityLabel={props.accessibilityLabel ? translateText(props.accessibilityLabel, language) : undefined}
  />;
}

function showAlert(title: string, message?: string, buttons?: Parameters<typeof NativeAlert.alert>[2]) {
  NativeAlert.alert(
    translateText(title, currentLanguage.value),
    message ? translateText(message, currentLanguage.value) : undefined,
    buttons?.map((button) => ({ ...button, text: button.text ? translateText(button.text, currentLanguage.value) : undefined })),
  );
}

type Screen = 'login' | 'home' | 'jobs' | 'workers' | 'myPosts' | 'bookings' | 'profile' | 'availability' | 'requirements' | 'request';
type Profile = Pick<DemoSession, 'userId' | 'displayName' | 'village' | 'phone'>;
type VoiceTarget = 'search' | 'work' | 'conversation' | 'confirmation';
type ConversationStep = 'idle' | 'work' | 'village' | 'date' | 'people' | 'done';
type ListingFormValue = { workDescription: string; village: string; startDate: string; duration: string; peopleCount: string; dailyWage: string };

const PROFILE_KEY = 'kaamsetu.demo.profile.v1';
const LOGGED_OUT_KEY = 'kaamsetu.demo.logged-out.v1';
const LANGUAGE_KEY = 'kaamsetu.language.v1';
const defaultProfile: Profile = { userId: 'dev-demo-user', displayName: 'रामलाल', village: 'मंदसौर', phone: '' };
const demoAccounts: Profile[] = [
  defaultProfile,
  { userId: 'demo-farmer-01', displayName: 'मोहनलाल', village: 'दलौदा', phone: '' },
  { userId: 'demo-worker-01', displayName: 'रामलाल', village: 'दलौदा', phone: '' },
];

function demoUserIdForPhone(phone: string) {
  let hash = 2166136261;
  for (const character of phone.replace(/\D/g, '')) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `demo-mobile-${(hash >>> 0).toString(16)}`;
}

export default function KaamsetuApp() {
  const [screen, setScreen] = useState<Screen>('home');
  const [language, setLanguage] = useState<AppLanguage>('hi');
  const [manualEntry, setManualEntry] = useState(false);
  const [returnScreen, setReturnScreen] = useState<'jobs' | 'workers'>('jobs');
  const [profile, setProfile] = useState<Profile>(defaultProfile);
  const [loginName, setLoginName] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginVillage, setLoginVillage] = useState('');
  const [location, setLocation] = useState<LocationPoint | null>(null);
  const [search, setSearch] = useState('');
  const [listings, setListings] = useState<Listing[]>([]);
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [matchingScreen, setMatchingScreen] = useState<'jobs' | 'workers' | null>(null);
  const [requestedListingIds, setRequestedListingIds] = useState<string[]>([]);
  const [bookings, setBookings] = useState<BookingRequest[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);
  const [requestedPeople, setRequestedPeople] = useState(1);
  const [requestPeopleLimit, setRequestPeopleLimit] = useState(1);
  const [form, setForm] = useState({
    workDescription: '',
    village: defaultProfile.village,
    startDate: dateAfter(1),
    duration: '3',
    peopleCount: '1',
    dailyWage: '500',
  });
  const [bookingsTab, setBookingsTab] = useState<'pending' | 'confirmed' | 'closed'>('pending');
  const [recognizing, setRecognizing] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [conversationStep, setConversationStep] = useState<ConversationStep>('idle');
  const [restartRequired, setRestartRequired] = useState(false);
  const [autoReview, setAutoReview] = useState(false);
  const [pendingListingSummary, setPendingListingSummary] = useState('');
  const conversationRetryCount = useRef(0);
  const pendingPost = useRef<(() => Promise<void>) | null>(null);
  const microphonePermissionGranted = useRef(false);
  const selectedVoice = useRef<string | undefined>(undefined);
  const voiceTarget = useRef<VoiceTarget | null>(null);
  const searchRef = useRef(search);
  const workRef = useRef(form.workDescription);

  currentLanguage.value = language;

  useEffect(() => {
    let active = true;
    Speech.getAvailableVoicesAsync().then((voices) => {
      if (!active) return;
      const prefix = language === 'hi' ? 'hi' : 'en';
      const matchingVoices = voices.filter((voice) => voice.language.toLowerCase().startsWith(prefix));
      const maleVoice = matchingVoices.find((voice) => /male|masculine/i.test(`${voice.name} ${voice.identifier}`));
      const clearVoice = matchingVoices.find((voice) => voice.quality === Speech.VoiceQuality.Enhanced) ?? matchingVoices[0];
      selectedVoice.current = (maleVoice ?? clearVoice)?.identifier;
    }).catch(() => undefined);
    return () => { active = false; };
  }, [language]);

  useSpeechRecognitionEvent('start', () => setRecognizing(true));
  useSpeechRecognitionEvent('end', () => setRecognizing(false));
  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results?.[0]?.transcript?.trim();
    if (!transcript) return;
    setHeardText(transcript);
    if (voiceTarget.current === 'search') {
      searchRef.current = transcript;
      setSearch(transcript);
    } else if (voiceTarget.current === 'work') {
      workRef.current = transcript;
      setForm(extractListingDetails(transcript, { workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' }));
    } else if (voiceTarget.current === 'confirmation') {
      voiceTarget.current = null;
      const answer = transcript.toLowerCase().replace(/[.,!?।]/g, ' ').trim();
      if (/(हाँ|हां|हा|haan|han|yes|yeah|yep|okay|ok|ठीक है|कर दो|कर दें|कर दीजिए|पोस्ट कर|सही है)/i.test(answer)) {
        setHeardText('हाँ, पोस्ट कर रहा हूँ।');
        const post = pendingPost.current;
        pendingPost.current = null;
        setPendingListingSummary('');
        if (post) void post();
      } else if (/(नहीं|नही|nah|no|बदल|रुक)/i.test(answer)) {
        pendingPost.current = null;
        setPendingListingSummary('');
        Speech.stop();
        setHeardText('ठीक है, पोस्ट नहीं की। जानकारी बदल सकते हैं।');
        speak('ठीक है, पोस्ट नहीं की। आप जानकारी बदल सकते हैं।');
      } else {
        setHeardText('कृपया हाँ या नहीं बोलें।');
        Speech.speak(language === 'hi' ? 'कृपया हाँ या नहीं बोलें। क्या मैं यह पोस्ट कर दूँ?' : 'Please say yes or no. Should I submit this post?', {
          language: language === 'hi' ? 'hi-IN' : 'en-IN', rate: 0.82, voice: selectedVoice.current,
          onDone: () => { void startVoice('confirmation'); },
        });
      }
    } else if (voiceTarget.current === 'conversation') {
      voiceTarget.current = null;
      conversationRetryCount.current = 0;
      const answer = transcript.trim();
      const continueWith = (step: Exclude<ConversationStep, 'idle' | 'done'>) => askConversationStep(step);
      if (conversationStep === 'work') {
        const unusable = answer.length < 2 || /^(yes|yeah|no|haan|han|आज|कल|परसों|today|tomorrow|\d+)$/i.test(answer);
        if (unusable) {
          askConversationStep('work', language === 'hi' ? 'काम का नाम बताएं, जैसे खेत की निराई।' : 'Please name the work, for example, weeding a field.');
          return;
        }
        setForm((current) => ({ ...current, workDescription: answer }));
        continueWith('village');
      } else if (conversationStep === 'village') {
        if (answer.length < 2 || /^(yes|yeah|no|haan|han|\d+)$/i.test(answer)) {
          askConversationStep('village', language === 'hi' ? 'गाँव का नाम बताएं।' : 'Please say the village name.');
          return;
        }
        const place = extractListingDetails(answer, { workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' }).village || answer.trim();
        setForm((current) => ({ ...current, village: place, workDescription: `${current.workDescription}\nगाँव ${answer}` }));
        continueWith('date');
      } else if (conversationStep === 'date') {
        const parsed = extractListingDetails(answer, { workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' });
        if (!parsed.startDate) {
          askConversationStep('date', 'तारीख समझ नहीं आई। आज, कल या तारीख बोलें।');
        } else {
          setForm((current) => ({ ...current, startDate: parsed.startDate, workDescription: `${current.workDescription}\nकाम शुरू: ${answer}` }));
          continueWith('people');
        }
      } else if (conversationStep === 'people') {
        const parsed = extractListingDetails(`${answer} लोग चाहिए`, { workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' });
        if (!parsed.peopleCount) {
          askConversationStep('people', 'कितने लोग चाहिए, संख्या में बोलें।');
        } else {
          setForm((current) => ({ ...current, peopleCount: parsed.peopleCount, workDescription: `${current.workDescription}\n${parsed.peopleCount} लोग चाहिए` }));
          setConversationStep('done');
          setAutoReview(true);
        }
      }
    }
  });
  useSpeechRecognitionEvent('error', (event) => {
    const failedTarget = voiceTarget.current;
    voiceTarget.current = null;
    setRecognizing(false);
    if (failedTarget === 'confirmation') {
      if (event.error === 'aborted') return;
      setHeardText('हाँ या नहीं साफ़ बोलें, या नीचे बटन दबाएँ।');
      Speech.speak(language === 'hi' ? 'क्या मैं यह पोस्ट कर दूँ? हाँ या नहीं बोलें।' : 'Should I submit this post? Say yes or no.', {
        language: language === 'hi' ? 'hi-IN' : 'en-IN', rate: 0.82, voice: selectedVoice.current,
        onDone: () => { void startVoice('confirmation'); },
      });
    } else if (failedTarget === 'conversation') {
      if (event.error === 'aborted') return;
      if (['no-speech', 'speech-timeout', 'no-match'].includes(event.error)) {
        conversationRetryCount.current += 1;
        const retry = conversationRetryCount.current;
        if (retry <= 3) {
          setHeardText('आवाज़ नहीं आई। अब बोलें।');
          setTimeout(() => {
            askConversationStep(conversationStep === 'idle' || conversationStep === 'done' ? 'work' : conversationStep, 'मैं सुन रहा हूँ। अब आराम से बोलें।');
          }, 120);
        } else {
          setHeardText('आवाज़ नहीं आई। बड़ा हरा बटन दबाकर फिर बोलें।');
        }
      } else {
        setHeardText('सुनने में दिक्कत हुई। बड़ा हरा बटन दबाकर फिर बोलें।');
      }
    } else if (event.error !== 'aborted') {
      showAlert('आवाज़ नहीं समझ आई', 'फिर बोलें या नीचे लिखकर जानकारी भरें।');
    }
  });

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(PROFILE_KEY).then((saved) => {
      if (!active) return;
      if (!saved) {
        AsyncStorage.getItem(LOGGED_OUT_KEY).then((loggedOut) => {
          if (active && loggedOut === 'true') setScreen('login');
        });
        return;
      }
      try {
        setProfile({ ...defaultProfile, ...JSON.parse(saved) });
      } catch {
        // Keep the development profile if stored data is incomplete.
      }
    });
    AsyncStorage.getItem(LANGUAGE_KEY).then((savedLanguage) => {
      if (active && (savedLanguage === 'hi' || savedLanguage === 'en')) setLanguage(savedLanguage);
    });
    getDemoSession().then((session) => {
      if (active) {
        setProfile((current) => current.userId === defaultProfile.userId
          ? { userId: session.userId, displayName: session.displayName, village: session.village, phone: session.phone || '' }
          : current);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const loadListings = useCallback(async (kind: 'jobs' | 'workers', nextPage = 0, append = false) => {
    setLoading(true);
    setError('');
    try {
      const filters = splitSearch(search);
      const result = await discover(kind, location, filters.work, filters.village, nextPage);
      const ownRequests = await getBookings(profile.userId).catch(() => []);
      const requestedIds = result.items.filter((listing) => ownRequests.some((request) =>
        request.applicantId === profile.userId && (request.listingId === listing.id
          || (listing.kind === 'AVAILABILITY' && request.recipientId === listing.ownerId
            && request.startDate <= listing.endDate && listing.startDate <= request.endDate))))
        .map((listing) => listing.id);
      setRequestedListingIds((current) => [...new Set([...(append ? current : []), ...requestedIds])]);
      setListings((current) => append ? [...current, ...result.items] : result.items);
      setPage(result.page);
      setHasMore(result.hasMore);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'सूची लोड नहीं हुई।');
      if (!append) setListings([]);
    } finally {
      setLoading(false);
    }
  }, [location, profile.userId, profile.village, search]);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setBookings(await getBookings(profile.userId));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'बुकिंग लोड नहीं हुई।');
      setBookings([]);
    } finally {
      setLoading(false);
    }
  }, [profile.userId]);

  const loadMyListings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setMyListings(await getMyListings(profile.userId));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'à¤†à¤ªà¤•à¥€ à¤ªà¥‹à¤¸à¥à¤Ÿ à¤¨à¤¹à¥€à¤‚ à¤–à¥à¤²à¥€à¥¤');
      setMyListings([]);
    } finally {
      setLoading(false);
    }
  }, [profile.userId]);

  const openMatchingListings = async (source: Listing) => {
    const destination = source.kind === 'REQUIREMENT' ? 'workers' : 'jobs';
    const matchLabel = source.kind === 'REQUIREMENT'
      ? 'आपकी पोस्ट जमा हो गई है। यह आपके काम से मेल खाते उपलब्ध मज़दूरों की सबसे अच्छी सूची है।'
      : 'आपकी उपलब्धता पोस्ट हो गई है। यह आपकी उपलब्धता से मेल खाते कामों की सबसे अच्छी सूची है।';
    setLoading(true);
    setError('');
    try {
      const matches = await getListingMatches(source.id);
      setListings(matches);
      setSearch('');
      setPage(0);
      setHasMore(false);
      setMatchingScreen(destination);
      setScreen(destination);
      const message = matches.length > 0 ? matchLabel : 'अभी आपकी तारीख़ और जगह से मेल खाती पोस्ट नहीं मिली। बाद में फिर देखें।';
      setHeardText(message);
      speak(message);
    } catch (problem) {
      setMatchingScreen(null);
      setScreen(destination);
      setHeardText('पोस्ट बन गई है, लेकिन मिलती हुई सूची अभी नहीं खुली।');
      setError(problem instanceof Error ? problem.message : 'मिलती हुई सूची नहीं खुली।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (matchingScreen && screen === matchingScreen) return;
    if (matchingScreen && screen !== matchingScreen) setMatchingScreen(null);
    if (screen === 'jobs' || screen === 'workers') {
      const timeout = setTimeout(() => { void loadListings(screen, 0, false); }, search ? 250 : 0);
      return () => clearTimeout(timeout);
    }
    if (screen === 'bookings') void loadBookings();
    if (screen === 'myPosts') void loadMyListings();
  }, [screen, search, location, matchingScreen, loadListings, loadBookings, loadMyListings]);

  const updateProfile = (field: keyof Profile, value: string) => {
    setProfile((current) => ({ ...current, [field]: value }));
  };

  const changeLanguage = async (nextLanguage: AppLanguage) => {
    setLanguage(nextLanguage);
    currentLanguage.value = nextLanguage;
    Speech.stop();
    try {
      await AsyncStorage.setItem(LANGUAGE_KEY, nextLanguage);
    } catch {
      // Keep the selected language in memory for this app session.
    }
  };

  const saveProfile = async () => {
    const phone = profile.phone.trim();
    if (phone && !/^\+?[0-9]{10,15}$/.test(phone)) {
      showAlert('मोबाइल नंबर जाँचें', '10 से 15 अंक लिखें। इस डेमो में OTP सत्यापन बंद है।');
      return;
    }
    setBusy(true);
    try {
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      showAlert('जानकारी सेव हो गई', 'आपका नाम और गाँव इस फ़ोन पर सेव है।');
    } catch {
      showAlert('सेव नहीं हुआ', 'कृपया फिर कोशिश करें।');
    } finally {
      setBusy(false);
    }
  };

  const chooseDemoAccount = () => {
    showAlert('डेमो खाता बदलें', 'दूसरे पक्ष के अनुरोध को देखकर जवाब देने के लिए खाता बदलें।', [
      ...demoAccounts.map((account) => ({
        text: `${account.displayName} · ${account.village}`,
        onPress: () => {
          setProfile(account);
          if (screen === 'login') {
            setForm((current) => ({ ...current, village: account.village }));
            setSearch('');
            setScreen('home');
          }
          void AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(account));
          void AsyncStorage.removeItem(LOGGED_OUT_KEY);
        },
      })),
      { text: 'वापस', style: 'cancel' },
    ]);
  };

  const logOut = async () => {
    Speech.stop();
    setPendingListingSummary('');
    pendingPost.current = null;
    setLoginName('');
    setLoginPhone('');
    setLoginVillage('');
    setScreen('login');
    try {
      await AsyncStorage.removeItem(PROFILE_KEY);
      await AsyncStorage.setItem(LOGGED_OUT_KEY, 'true');
    } catch {
      // Keep the logout screen open even if local storage cannot be updated.
    }
  };

  const continueDemoLogin = async () => {
    const digits = loginPhone.replace(/\D/g, '');
    const name = loginName.trim();
    const village = loginVillage.trim();
    if (!name || !village || digits.length < 10 || digits.length > 15) {
      showAlert('जानकारी पूरी करें', 'नाम, गाँव और 10 से 15 अंकों का मोबाइल नंबर लिखें।');
      return;
    }
    const nextProfile: Profile = {
      userId: demoUserIdForPhone(digits),
      displayName: name,
      village,
      phone: digits,
    };
    setProfile(nextProfile);
    setForm((current) => ({ ...current, village }));
    setSearch('');
    setScreen('home');
    try {
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(nextProfile));
      await AsyncStorage.removeItem(LOGGED_OUT_KEY);
    } catch {
      showAlert('सेव नहीं हुआ', 'यह demo खाता इस बार फोन में सेव नहीं हुआ।');
    }
  };

  const getCurrentLocation = async () => {
    setError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        showAlert('लोकेशन की अनुमति नहीं मिली', 'आप गाँव के नाम से भी काम और मज़दूर खोज सकते हैं।');
        return;
      }
      const result = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocation({ latitude: result.coords.latitude, longitude: result.coords.longitude });
      showAlert('लोकेशन मिल गई', 'अब पास के नतीजे पहले दिखेंगे।');
    } catch {
      showAlert('लोकेशन नहीं मिली', 'GPS चालू करें या गाँव का नाम लिखकर खोजें।');
    }
  };

  const chooseVillage = () => {
    showAlert('अपना गाँव चुनें', 'पास के काम और मज़दूर दिखाने के लिए गाँव चुनें।', [
      ...['मंदसौर', 'दलौदा', 'पिपलिया', 'सीतामऊ', 'नीमच', 'इंदौर'].map((village) => ({
        text: village,
        onPress: () => {
          setLocation(null);
          setProfile((current) => ({ ...current, village }));
        },
      })),
      { text: 'फ़ोन की जगह लें', onPress: () => { void getCurrentLocation(); } },
      { text: 'वापस', style: 'cancel' },
    ]);
  };

  const startVoice = async (target: VoiceTarget) => {
    voiceTarget.current = target;
    try {
      if (!microphonePermissionGranted.current) {
        const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
        if (!permission.granted) {
          voiceTarget.current = null;
          showAlert('माइक्रोफ़ोन की अनुमति चाहिए', 'आप लिखकर भी जानकारी भर सकते हैं।');
          return;
        }
        microphonePermissionGranted.current = true;
      }
      ExpoSpeechRecognitionModule.start({
        lang: language === 'hi' ? 'hi-IN' : 'en-IN', interimResults: target !== 'conversation' && target !== 'confirmation', continuous: false,
      });
    } catch {
      voiceTarget.current = null;
      showAlert('वॉइस के लिए डेवलपमेंट बिल्ड चाहिए', 'लिखकर जानकारी भरना अभी भी काम करता है।');
    }
  };

  const speak = (text: string) => Speech.speak(translateText(text, language), {
    language: language === 'hi' ? 'hi-IN' : 'en-IN', rate: 0.82, voice: selectedVoice.current,
  });

  const askConversationStep = (step: Exclude<ConversationStep, 'idle' | 'done'>, retryMessage?: string) => {
    const worker = screen === 'availability';
    const questions = language === 'en' ? {
      work: worker ? 'What work can you do?' : 'What work do you need done?',
      village: worker ? 'Which village are you available to work in?' : 'Which village is the work in?',
      date: worker ? 'When can you start? Say today, tomorrow, or a date.' : 'When should the work start? Say today, tomorrow, or a date.',
      people: worker ? 'How many workers are available? Say a number.' : 'How many people do you need? Say a number.',
    } : {
      work: worker ? 'आप कौन सा काम कर सकते हैं?' : 'कौन सा काम करवाना है?',
      village: worker ? 'आप किस गाँव में काम के लिए उपलब्ध हैं?' : 'काम किस गाँव में करवाना है?',
      date: worker ? 'आप कब से काम पर आ सकते हैं? आज, कल या तारीख बताएं।' : 'काम कब से करवाना है? आज, कल या तारीख बताएं।',
      people: worker ? 'कितने मज़दूर उपलब्ध हैं? संख्या बताएं।' : 'कितने लोग चाहिए? संख्या बताएं।',
    };
    setConversationStep(step);
    setHeardText(retryMessage || questions[step]);
    Speech.stop();
    Speech.speak(translateText(retryMessage ? `${retryMessage} ${questions[step]}` : questions[step], language), {
      language: language === 'hi' ? 'hi-IN' : 'en-IN', rate: 0.82, voice: selectedVoice.current,
      onDone: () => { void startVoice('conversation'); },
      onError: () => {
        setHeardText('आवाज़ नहीं चली। बड़ा हरा बटन दबाकर फिर बोलें।');
      },
    });
  };

  const startConversation = () => {
    if (restartRequired && form.workDescription.trim()) {
      setHeardText('पूरा बॉक्स साफ़ करें, फिर शुरू से भरें।');
      speak('कुछ जानकारी हट गई है। पूरा बॉक्स साफ़ करें और फिर शुरू से भरें।');
      return;
    }
    setRestartRequired(false);
    setAutoReview(false);
    if (conversationStep !== 'idle' && conversationStep !== 'done') {
      askConversationStep(conversationStep);
      return;
    }
    if (conversationStep === 'idle' && (form.workDescription.trim() || form.village || form.startDate || form.peopleCount)) {
      const nextStep: Exclude<ConversationStep, 'idle' | 'done'> = !form.workDescription.trim() ? 'work'
        : !form.village ? 'village' : !form.startDate ? 'date' : 'people';
      askConversationStep(nextStep);
      return;
    }
    setForm({ workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' });
    workRef.current = '';
    setHeardText('मैं एक-एक सवाल पूछूँगा।');
    askConversationStep('work');
  };

  const handleListingTextChange = (text: string) => {
    const previous = form.workDescription;
    const parsed = extractListingDetails(text, { workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' });
    setForm(parsed);
    workRef.current = parsed.workDescription;
    if (!text.trim() && previous.trim()) {
      voiceTarget.current = null;
      ExpoSpeechRecognitionModule.stop();
      Speech.stop();
      setRestartRequired(false);
      conversationRetryCount.current = 0;
      askConversationStep('work', 'सब जानकारी हट गई है। अब शुरू से भरते हैं।');
      return;
    }
    const needs = conversationStep === 'village' ? !parsed.workDescription.trim()
      : conversationStep === 'date' ? !parsed.workDescription.trim() || !parsed.village
      : conversationStep === 'people' ? !parsed.workDescription.trim() || !parsed.village || !parsed.startDate
      : conversationStep === 'done' ? !parsed.workDescription.trim() || !parsed.village || !parsed.startDate || !parsed.peopleCount
      : false;
    if (needs) {
      voiceTarget.current = null;
      ExpoSpeechRecognitionModule.stop();
      Speech.stop();
      setConversationStep('idle');
      setRestartRequired(true);
      setHeardText('कुछ जानकारी हट गई है। पूरा बॉक्स साफ़ करें और शुरू से भरें।');
      speak('कुछ जानकारी हट गई है। पूरा बॉक्स साफ़ करें और शुरू से भरें।');
      return;
    }
    if (text.trim() && conversationStep !== 'done' && parsed.workDescription.trim() && parsed.village
      && parsed.startDate && parsed.peopleCount && Number(parsed.peopleCount) > 0) {
      setConversationStep('done');
      setAutoReview(true);
    }
  };

  const openForm = (kind: 'availability' | 'requirements') => {
    setManualEntry(false);
    pendingPost.current = null;
    setPendingListingSummary('');
    setReturnScreen(screen === 'workers' ? 'workers' : 'jobs');
    setConversationStep('idle');
    setHeardText('');
    Speech.stop();
    setForm({
      workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '',
    });
    workRef.current = '';
    setScreen(kind);
  };

  const submitListing = () => {
    const extracted = extractListingDetails(form.workDescription, { workDescription: '', village: '', startDate: '', duration: '', peopleCount: '', dailyWage: '' });
    const details = {
      ...extracted,
      village: form.village || extracted.village,
      startDate: form.startDate || extracted.startDate,
      peopleCount: form.peopleCount || extracted.peopleCount,
      dailyWage: form.dailyWage || extracted.dailyWage,
      duration: form.duration || extracted.duration,
    };
    const workDescription = details.workDescription.trim();
    const village = details.village.trim();
    const peopleCount = Number(details.peopleCount) || 0;
    const dailyWage = Number(details.dailyWage) || 0;
    const duration = Number(details.duration) || 1;
    const date = new Date(`${details.startDate}T12:00:00`);
    if (!workDescription || !village || Number.isNaN(date.getTime()) || !details.peopleCount
      || !Number.isInteger(peopleCount) || peopleCount < 1 || peopleCount > 500) {
      const missing = [
        !workDescription && 'कौन सा काम', !village && 'कहाँ', Number.isNaN(date.getTime()) && 'कब',
        (!details.peopleCount || peopleCount < 1 || peopleCount > 500) && 'कितने लोग',
      ].filter(Boolean).join(' और ');
      showAlert('अभी पोस्ट नहीं हो सकती', screen === 'requirements'
        ? `इसी बॉक्स में यह भी लिखें: ${missing}।\n\nउदाहरण: मंदसौर में 4 जनवरी से घर की दीवार का काम, 3 लोग चाहिए।`
        : `इसी बॉक्स में यह भी लिखें: ${missing}।\n\nउदाहरण: दलौदा में कल से खेत की निराई के लिए 2 मज़दूर उपलब्ध हैं।`);
      return;
    }
    const end = new Date(date);
    end.setDate(end.getDate() + duration - 1);
    const endLocal = new Date(end.getTime() - end.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    const payload = {
      ownerId: profile.userId,
      ownerName: profile.displayName,
      ownerPhone: profile.phone.trim(),
      workDescription,
      village,
      latitude: location?.latitude ?? null,
      longitude: location?.longitude ?? null,
      startDate: details.startDate,
      endDate: endLocal,
      peopleCount,
      dailyWage,
    };
    const post = async () => {
      Speech.stop();
      setBusy(true);
      try {
        const created = await createListing(screen === 'availability' ? 'availability' : 'requirements', payload);
        pendingPost.current = null;
        setPendingListingSummary('');
        await openMatchingListings(created);
      } catch (problem) {
        showAlert('पोस्ट नहीं हुआ', problem instanceof Error ? problem.message : 'कृपया फिर कोशिश करें।');
      } finally {
        setBusy(false);
      }
    };
    const readableWork = workDescription.split('\n')
      .filter((line) => !/^\s*(गाँव|गांव|काम शुरू:|\d+\s+लोग चाहिए)/u.test(line))
      .join(' ').trim() || workDescription;
    const readback = language === 'hi'
      ? `काम ${readableWork}। जगह ${village}। तारीख ${shortDate(details.startDate)}। ${peopleCount} लोग। मज़दूरी ${dailyWage > 0 ? `${dailyWage} रुपये प्रति व्यक्ति रोज़` : 'बात करके तय होगी'}।`
      : `Work: ${readableWork}. Village: ${village}. Date: ${shortDate(details.startDate, 'en')}. ${peopleCount} people. Wage: ${dailyWage > 0 ? `${dailyWage} rupees per person per day` : 'to be agreed in person'}.`;
    pendingPost.current = post;
    setPendingListingSummary(language === 'hi'
      ? `${readableWork}\n${village} · ${shortDate(details.startDate, language)}\n${peopleCount} लोग · ${dailyWage > 0 ? `₹${dailyWage} प्रति व्यक्ति रोज़` : 'मज़दूरी बात करके तय होगी'}`
      : `${readableWork}\n${village} · ${shortDate(details.startDate, language)}\n${peopleCount} people · ${dailyWage > 0 ? `₹${dailyWage} per person per day` : 'Wage to be agreed in person'}`);
    Speech.stop();
    Speech.speak(language === 'hi'
      ? `मैं आपकी जानकारी दोहरा रहा हूँ। ${readback} क्या मैं यह पोस्ट कर दूँ? हाँ या नहीं बोलें।`
      : `I am repeating your details. ${readback} Should I submit this post? Say yes or no.`, {
      language: language === 'hi' ? 'hi-IN' : 'en-IN', rate: 0.82, voice: selectedVoice.current,
      onDone: () => { void startVoice('confirmation'); },
      onError: () => setHeardText('नीचे हाँ, पोस्ट करें या जानकारी बदलें दबाएँ।'),
    });
  };

  useEffect(() => {
    if (!autoReview || conversationStep !== 'done') return;
    setAutoReview(false);
    submitListing();
  }, [autoReview, conversationStep]);

  const beginRequest = async (listing: Listing) => {
    if (listing.ownerId === profile.userId) {
      showAlert('यह आपकी अपनी पोस्ट है', 'अपनी पोस्ट देखने के लिए “मेरी पोस्ट” खोलें।');
      return;
    }
    if (requestedListingIds.includes(listing.id)) {
      showAlert('अनुरोध पहले भेजा है', 'इस पोस्ट पर आप एक ही बार अनुरोध भेज सकते हैं।');
      return;
    }
    setBusy(true);
    let limit = 1;
    try {
      const capacity = listing.kind === 'AVAILABILITY'
        ? await getListingCapacity(listing.id)
        : await getWorkerCapacity(profile.userId, listing.startDate, listing.endDate);
      limit = capacity.availableWorkers;
    } catch {
      limit = 1;
    } finally {
      setBusy(false);
    }
    if (limit < 1) {
      showAlert('अभी लोग उपलब्ध नहीं हैं', listing.kind === 'AVAILABILITY'
        ? 'इस मज़दूर के लोग दूसरे काम के लिए पक्के हो चुके हैं।'
        : 'आपके मज़दूर इन्हीं तारीखों में दूसरे काम के लिए request भेज चुके हैं।');
      return;
    }
    setSelectedListing(listing);
    setRequestedPeople(1);
    setRequestPeopleLimit(limit);
    setScreen('request');
  };

  const sendRequest = () => {
    if (!selectedListing) return;
    const listing = selectedListing;
    setBusy(true);
    void createBookingRequest({
      listingId: listing.id,
      applicantId: profile.userId,
      applicantName: profile.displayName,
      applicantPhone: profile.phone.trim(),
      peopleCount: requestedPeople,
    }).then(() => {
      setRequestedListingIds((current) => [...new Set([...current, listing.id])]);
      setScreen('bookings');
      setBookingsTab('pending');
      showAlert('अनुरोध भेज दिया', 'जवाब आने पर यह “मेरी बुकिंग” में दिखेगा।');
    }).catch((problem: unknown) => {
      showAlert('अनुरोध नहीं गया', problem instanceof Error ? problem.message : 'कृपया फिर कोशिश करें।');
    }).finally(() => setBusy(false));
  };

  const answerRequest = (item: BookingRequest, decision: 'ACCEPT' | 'DECLINE') => {
    const accept = decision === 'ACCEPT';
    showAlert(
      accept ? 'काम पक्का करें?' : 'अनुरोध मना करें?',
      accept
        ? `${item.workDescription} · ${item.peopleCount} लोग · ₹${item.dailyWage} प्रति व्यक्ति/दिन। पुष्टि के बाद ही संपर्क की जानकारी साझा होगी।`
        : 'दूसरे व्यक्ति को बताया जाएगा कि आप यह अनुरोध स्वीकार नहीं कर रहे हैं।',
      [
        { text: 'वापस', style: 'cancel' },
        { text: accept ? 'हाँ, काम पक्का करें' : 'अनुरोध मना करें', style: accept ? 'default' : 'destructive', onPress: async () => {
          setBusy(true);
          try {
            await respondToRequest(item.id, profile.userId, decision);
            await loadBookings();
            if (!accept) setBookingsTab('closed');
          } catch (problem) {
            showAlert('बदलाव सेव नहीं हुआ', problem instanceof Error ? problem.message : 'कृपया फिर कोशिश करें।');
          } finally {
            setBusy(false);
          }
        } },
      ],
    );
  };

  const cancelRequest = (item: BookingRequest) => {
    const reasons = ['अब ज़रूरत नहीं', 'तारीख बदल गई', 'दूसरा कारण'];
    showAlert('काम रद्द करने का कारण चुनें', 'यह कारण दूसरे व्यक्ति को दिखेगा।', [
      ...reasons.map((reason) => ({
        text: reason,
        onPress: () => showAlert(
          'रद्द करने की पुष्टि',
          `${item.workDescription} का अनुरोध रद्द होगा।`,
          [
            { text: 'वापस', style: 'cancel' },
            { text: 'रद्द करें', style: 'destructive', onPress: async () => {
              setBusy(true);
              try {
                await cancelBookingRequest(item.id, profile.userId, reason);
                await loadBookings();
                setBookingsTab('closed');
              } catch (problem) {
                showAlert('रद्द नहीं हुआ', problem instanceof Error ? problem.message : 'कृपया फिर कोशिश करें।');
              } finally {
                setBusy(false);
              }
            } },
          ],
        ),
      })),
      { text: 'वापस', style: 'cancel' },
    ]);
  };

  const screenHeading = useMemo(() => ({
    login: 'दूसरे नंबर से demo में आएँ',
    home: 'नमस्ते 👋', jobs: 'पास के काम', workers: 'पास के मज़दूर', myPosts: 'मेरी पोस्ट',
    bookings: 'मेरी बुकिंग', profile: 'मेरी जानकारी', availability: 'अपनी उपलब्धता बताएं',
    requirements: 'मज़दूरों के लिए काम पोस्ट करें', request: 'काम की बात बताएं',
  }[screen]), [screen]);

  const currentPlace = location ? 'वर्तमान लोकेशन' : profile.village || 'गाँव चुनें';

  return (
    <LanguageContext.Provider value={language}>
    <View style={styles.app}>
      <StatusBar style="dark" />
      <View style={styles.topbar}>
        <Pressable style={styles.brand} onPress={() => { if (screen !== 'login') setScreen('home'); }}>
          <View style={styles.logo}><Text style={styles.logoText}>क</Text></View>
          <Text style={styles.brandName}>कामसेतु</Text>
        </Pressable>
        {screen !== 'login' && <View style={styles.topActions}>
          <Pressable style={styles.locationPill} onPress={chooseVillage}>
            <Text style={styles.locationText}>मेरा गाँव</Text>
            <Text numberOfLines={1} style={styles.villageText}>{currentPlace.replace('गाँव चुनें', profile.village || 'मंदसौर').replace('मंदसौर', 'मंदसौर')}⌄</Text>
          </Pressable>
        </View>}
      </View>

      <KeyboardAvoidingView style={styles.main} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {screen !== 'home' && screen !== 'login' && screen !== 'bookings' && screen !== 'profile' && screen !== 'myPosts' && (
            <Pressable style={styles.backButton} onPress={() => setScreen(screen === 'request' ? (selectedListing?.kind === 'REQUIREMENT' ? 'jobs' : 'workers') : (screen === 'availability' || screen === 'requirements' ? returnScreen : 'home'))}>
              <Text style={styles.backText}>‹ वापस</Text>
            </Pressable>
          )}
          <View style={styles.headingRow}>
            <View style={styles.headingCopy}>
              <Text style={styles.pageTitle}>{screen === 'request' && selectedListing
                ? selectedListing.kind === 'AVAILABILITY' ? 'मज़दूर चुनें' : 'काम के लिए आवेदन करें'
                : screenHeading}</Text>
              {screen === 'home' && <Text style={styles.subheading}>आज आपको क्या करना है?</Text>}
              {screen === 'jobs' && <Text style={styles.subheading}>गाँव और दूरी के हिसाब से, पास वाले पहले।</Text>}
              {screen === 'workers' && <Text style={styles.subheading}>गाँव और दूरी के हिसाब से, पास वाले पहले।</Text>}
              {screen === 'availability' && <Text style={styles.subheading}>कौन सा काम कर सकते हैं, कहाँ, कब से और कितने लोग?</Text>}
              {screen === 'requirements' && <Text style={styles.subheading}>क्या काम, कहाँ, कब और कितने लोग चाहिए—बस इतना बताएं।</Text>}
              {screen === 'bookings' && <Text style={styles.subheading}>जवाब का इंतज़ार और पक्के काम यहाँ देखें।</Text>}
              {screen === 'myPosts' && <Text style={styles.subheading}>आपने जो काम या मज़दूरों की उपलब्धता बताई है, वह यहाँ दिखेगी।</Text>}
              {screen === 'profile' && <Text style={styles.subheading}>एक ही खाता, काम देना या काम ढूँढना।</Text>}
            </View>
            {(screen === 'jobs' || screen === 'workers') && <Pill text={`${listings.length.toLocaleString('hi-IN')} नतीजे`} />}
          </View>

          {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text></View> : null}

          {screen === 'login' && (
            <View style={styles.loginCard}>
              <Text style={styles.loginIntro}>यह demo login है। यहाँ OTP नहीं आएगा।</Text>
              <Text style={styles.profileFieldLabel}>आपका नाम</Text>
              <TextInput value={loginName} onChangeText={setLoginName} placeholder="जैसे: रामलाल" placeholderTextColor={COLORS.muted} style={styles.loginInput} />
              <Text style={styles.profileFieldLabel}>मोबाइल नंबर</Text>
              <TextInput value={loginPhone} onChangeText={setLoginPhone} placeholder="10 अंकों का नंबर" placeholderTextColor={COLORS.muted} keyboardType="phone-pad" style={styles.loginInput} />
              <Text style={styles.profileFieldLabel}>आपका गाँव</Text>
              <TextInput value={loginVillage} onChangeText={setLoginVillage} placeholder="गाँव का नाम" placeholderTextColor={COLORS.muted} style={styles.loginInput} />
              <PrimaryButton title="Demo में जारी रखें" onPress={() => { void continueDemoLogin(); }} />
              <Pressable style={styles.loginDemoAccounts} onPress={chooseDemoAccount}><Text style={styles.loginDemoAccountsText}>पहले से बने demo खाते चुनें</Text></Pressable>
              <Text style={styles.loginDisclaimer}>इस testing account की पहचान नंबर से बनेगी। नंबर verify नहीं होगा।</Text>
            </View>
          )}

          {screen === 'home' && (
            <>
              <View style={styles.homeGrid}>
                <ActionCard title="मुझे मज़दूर चाहिए" subtitle="पास के मज़दूर देखें" icon="👥" onPress={() => { setSearch(''); setScreen('workers'); }} />
                <ActionCard title="मुझे काम चाहिए" subtitle="पास के काम देखें" icon="🌾" onPress={() => { setSearch(''); setScreen('jobs'); }} />
              </View>
              <View style={styles.infoStrip}>
                <Text style={styles.infoText}>कहें “दलौदा में कटाई का काम”। भेजने से पहले अपनी जानकारी देख लें।</Text>
              </View>
              {!!heardText && <VoiceResult text={heardText} onWorkers={() => { setSearch(heardText); setScreen('workers'); }} onJobs={() => { setSearch(heardText); setScreen('jobs'); }} onRetry={() => { setHeardText(''); void startVoice('search'); }} />}
            </>
          )}

          {(screen === 'jobs' || screen === 'workers') && (
            <>
              <View style={styles.listTools}>
                <View style={styles.searchBox}>
                  <Text style={styles.searchIcon}>⌕</Text>
                  <TextInput
                    value={search}
                    onChangeText={(value) => { setMatchingScreen(null); setSearch(value); }}
                    placeholder="खास काम या गाँव खोजें"
                    placeholderTextColor={COLORS.muted}
                    style={styles.searchInput}
                    returnKeyType="search"
                  />
                  <Pressable style={styles.searchMic} accessibilityLabel="बोलकर खोजें" onPress={() => startVoice('search')}>
                    <Text style={styles.searchMicText}>{recognizing ? '■' : '🎙'}</Text>
                  </Pressable>
                </View>
                {!!heardText && <Text style={styles.heardLine}>आपने कहा: {heardText}</Text>}
                <View style={styles.quickActions}>
                  {screen === 'jobs' ? (
                    <Pressable style={styles.quickAction} onPress={() => openForm('availability')}><Text style={styles.quickIcon}>＋</Text><View style={{ flex: 1 }}><Text style={styles.quickTitle}>काम नहीं मिला?</Text><Text style={styles.quickSub}>अपनी उपलब्धता बताएं</Text></View><Text style={styles.quickArrow}>›</Text></Pressable>
                  ) : (
                    <Pressable style={styles.quickAction} onPress={() => openForm('requirements')}><Text style={styles.quickIcon}>＋</Text><View style={{ flex: 1 }}><Text style={styles.quickTitle}>मज़दूरों के लिए काम पोस्ट करें</Text><Text style={styles.quickSub}>लोगों की संख्या और रोज़ की मज़दूरी लिखें</Text></View><Text style={styles.quickArrow}>›</Text></Pressable>
                  )}
                </View>
              </View>
              {loading && listings.length === 0 ? <Loading /> : listings.length === 0 ? <EmptyState title="अभी नतीजे नहीं मिले" body="दूसरा काम या गाँव खोजें, या नई जानकारी पोस्ट करें।" /> : (
                <View style={styles.list}>
                  {listings.map((item) => <ListingCard key={item.id} item={item} own={item.ownerId === profile.userId} requested={requestedListingIds.includes(item.id)} onChoose={() => void beginRequest(item)} />)}
                </View>
              )}
              {hasMore && !loading && <Pressable style={styles.moreButton} onPress={() => void loadListings(screen, page + 1, true)}><Text style={styles.moreButtonText}>और नतीजे देखें</Text></Pressable>}
              {loading && listings.length > 0 && <ActivityIndicator color={COLORS.green} style={{ margin: 14 }} />}
            </>
          )}

          {(screen === 'availability' || screen === 'requirements') && (
            <>
              <ListingForm
                kind={screen}
                value={form}
                onChange={(field, value) => {
                  if (field === 'workDescription' && !manualEntry) {
                    handleListingTextChange(value);
                    return;
                  }
                  const next = { ...form, [field]: value };
                  setForm(next);
                  if (manualEntry && next.workDescription.trim() && next.village.trim() && next.startDate
                    && Number(next.peopleCount) > 0 && Number.isInteger(Number(next.peopleCount))) {
                    setConversationStep('done');
                    setAutoReview(true);
                  }
                }}
                manualEntry={manualEntry}
                onManualEntryChange={setManualEntry}
                onConversation={() => { setManualEntry(false); startConversation(); }}
                conversationStep={conversationStep}
                restartRequired={restartRequired}
                recognizing={recognizing}
                heardText={heardText}
                onSubmit={submitListing}
                busy={busy}
              />
              {!!pendingListingSummary && (
                <View style={styles.confirmationCard}>
                  <Text style={styles.confirmationTitle}>क्या मैं यह पोस्ट कर दूँ?</Text>
                  <Text style={styles.confirmationSummary}>{pendingListingSummary}</Text>
                  <Text style={styles.confirmationHint}>{recognizing ? 'आपकी आवाज़ सुन रहा हूँ…' : '“हाँ” या “नहीं” बोलें'}</Text>
                  <Pressable style={styles.confirmationYes} onPress={() => {
                    Speech.stop();
                    const post = pendingPost.current;
                    pendingPost.current = null;
                    setPendingListingSummary('');
                    if (post) void post();
                  }}>
                    <Text style={styles.confirmationYesText}>हाँ, पोस्ट करें</Text>
                  </Pressable>
                  <Pressable style={styles.confirmationEdit} onPress={() => {
                    Speech.stop();
                    voiceTarget.current = null;
                    pendingPost.current = null;
                    setPendingListingSummary('');
                    setHeardText('जानकारी बदलकर फिर पोस्ट करें।');
                  }}>
                    <Text style={styles.confirmationEditText}>नहीं, जानकारी बदलें</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}

          {screen === 'request' && selectedListing && (
            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>{selectedListing.kind === 'REQUIREMENT' ? 'काम के लिए अनुरोध' : 'मज़दूर चुनें'}</Text>
              <Text style={styles.requestTitle}>{selectedListing.workDescription}</Text>
              <Text style={styles.cardMeta}>{selectedListing.ownerName} · {selectedListing.village} · {distanceLabel(selectedListing.distanceKm, language)}</Text>
              <View style={styles.detailRows}>
                <DetailRow label="तारीख" value={`${shortDate(selectedListing.startDate, language)} ${language === 'hi' ? 'से' : 'to'} ${shortDate(selectedListing.endDate, language)}`} />
        <DetailRow label="मज़दूरी" value={selectedListing.dailyWage > 0 ? `₹${selectedListing.dailyWage.toLocaleString('hi-IN')} प्रति व्यक्ति/दिन` : 'बात करके तय होगी'} />
                <DetailRow label={selectedListing.kind === 'REQUIREMENT' ? 'माँगे गए लोग' : 'उपलब्ध लोग'} value={selectedListing.peopleCount.toLocaleString('hi-IN')} />
              </View>
              {requestPeopleLimit > 1 && (
                <View style={styles.countControl}>
                  <View style={{ flex: 1 }}><Text style={styles.inputLabel}>{selectedListing.kind === 'REQUIREMENT' ? 'आपकी टीम से कितने मज़दूर आएँगे?' : 'कितने मज़दूर चाहिए?'}</Text><Text style={styles.fieldHint}>अभी {requestPeopleLimit} लोग उपलब्ध हैं।</Text></View>
                  <Pressable style={styles.stepButton} onPress={() => setRequestedPeople((n) => Math.max(1, n - 1))}><Text style={styles.stepText}>−</Text></Pressable>
                  <Text style={styles.peopleCount}>{requestedPeople.toLocaleString('hi-IN')}</Text>
                  <Pressable style={styles.stepButton} onPress={() => setRequestedPeople((n) => Math.min(requestPeopleLimit, n + 1))}><Text style={styles.stepText}>＋</Text></Pressable>
                </View>
              )}
              <View style={styles.notice}><Text style={styles.noticeText}>अनुरोध भेजने के बाद सामने वाला जवाब देगा। जवाब मिलने पर यह “मेरी बुकिंग” में दिखेगा।</Text></View>
              <PrimaryButton title={selectedListing.kind === 'AVAILABILITY' ? 'मज़दूर से काम पूछें' : 'काम के लिए आवेदन भेजें'} onPress={sendRequest} busy={busy} />
            </View>
          )}

          {screen === 'myPosts' && (
            loading ? <Loading /> : myListings.length === 0
              ? <EmptyState title="आपकी कोई पोस्ट नहीं है" body="काम या अपनी उपलब्धता बताकर पोस्ट करें। पोस्ट यहाँ दिखेगी।" />
              : <View style={styles.list}>{myListings.map((item) => (
                <View key={item.id} style={styles.myPostCard}>
                  <View style={styles.myPostTop}>
                    <Pill text={item.kind === 'REQUIREMENT' ? 'मज़दूर चाहिए' : 'मैं काम कर सकता हूँ'} green />
                    <Pill text={item.status === 'ACTIVE' ? 'दिख रही है' : item.status === 'FILLED' ? 'लोग मिल गए' : item.status === 'EXPIRED' ? 'समय पूरा' : 'बंद'} green={item.status === 'ACTIVE'} />
                  </View>
                  <Text style={styles.myPostTitle}>{item.workDescription}</Text>
                  <Text style={styles.myPostMeta}>{item.village} · {shortDate(item.startDate, language)} · {item.peopleCount} {item.kind === 'REQUIREMENT' ? (language === 'hi' ? 'लोग चाहिए' : 'people needed') : (language === 'hi' ? 'मज़दूर उपलब्ध' : 'workers available')}</Text>
                  <Text style={styles.myPostNote}>{language === 'hi' ? 'यह आपकी पोस्ट है। इस पर आप request नहीं भेज सकते।' : 'This is your post. You cannot send a request to it.'}</Text>
                  <Pressable style={styles.myPostMatchButton} onPress={() => { void openMatchingListings(item); }}>
                    <Text style={styles.myPostMatchText}>{item.kind === 'REQUIREMENT' ? 'मिलते मज़दूर देखें' : 'मिलते काम देखें'} →</Text>
                  </Pressable>
                </View>
              ))}</View>
          )}

          {screen === 'bookings' && (
            <>
              <View style={styles.bookingToolbar}>
                <Text style={styles.bookingTotal}>{bookings.length} {language === 'hi' ? 'अनुरोध' : 'requests'}</Text>
                <Pressable style={styles.bookingRefresh} onPress={() => { void loadBookings(); }} disabled={loading}>
                  <Text style={styles.bookingRefreshText}>{loading ? 'देख रहे हैं…' : '↻　ताज़ा करें'}</Text>
                </Pressable>
              </View>
              <View style={styles.segment}>
                <SegmentButton label="जवाब बाकी" active={bookingsTab === 'pending'} onPress={() => setBookingsTab('pending')} />
                <SegmentButton label="पक्का काम" active={bookingsTab === 'confirmed'} onPress={() => setBookingsTab('confirmed')} />
                <SegmentButton label="पुराने" active={bookingsTab === 'closed'} onPress={() => setBookingsTab('closed')} />
              </View>
              {loading ? <Loading /> : (() => {
                const visible = bookings.filter((item) => bookingsTab === 'closed'
                  ? item.status === 'CANCELLED' || item.status === 'DECLINED'
                  : item.status === (bookingsTab === 'pending' ? 'PENDING' : 'CONFIRMED'));
                if (visible.length === 0) return <EmptyState
                  title={bookingsTab === 'pending' ? 'जवाब बाकी नहीं' : bookingsTab === 'confirmed' ? 'अभी कोई पक्का काम नहीं' : 'पुराने अनुरोध नहीं हैं'}
                  body={bookingsTab === 'pending' ? 'आपके भेजे अनुरोध और आपको आए अनुरोध यहाँ दिखेंगे।' : bookingsTab === 'confirmed' ? 'काम पक्का होने पर उसकी जानकारी यहाँ दिखेगी।' : 'रद्द या मना किए गए अनुरोध यहाँ मिलेंगे।'}
                />;
                return <View style={styles.list}>{visible.map((item) => <BookingCard key={item.id} item={item} currentUserId={profile.userId} onAccept={() => answerRequest(item, 'ACCEPT')} onDecline={() => answerRequest(item, 'DECLINE')} onCancel={() => cancelRequest(item)} />)}</View>;
              })()}
            </>
          )}

          {screen === 'profile' && (
            <>
              <View style={styles.profileIdentityCard}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{profile.displayName.slice(0, 1)}</Text></View>
                <View style={{ flex: 1 }}><Text style={styles.profileName}>{profile.displayName}</Text><Text style={styles.profileCaption}>{profile.village}</Text></View>
              </View>
              <View style={styles.profileDetailsCard}>
                <Text style={styles.profileFieldLabel}>भाषा / Language</Text>
                <View style={styles.languageOptions}>
                  <Pressable style={[styles.languageOption, language === 'hi' && styles.languageOptionActive]} onPress={() => { void changeLanguage('hi'); }}>
                    <Text style={[styles.languageOptionText, language === 'hi' && styles.languageOptionTextActive]}>हिंदी</Text>
                  </Pressable>
                  <Pressable style={[styles.languageOption, language === 'en' && styles.languageOptionActive]} onPress={() => { void changeLanguage('en'); }}>
                    <Text style={[styles.languageOptionText, language === 'en' && styles.languageOptionTextActive]}>English</Text>
                  </Pressable>
                </View>
                <Text style={styles.profileFieldLabel}>मोबाइल नंबर</Text>
                <TextInput value={profile.phone} onChangeText={(value) => updateProfile('phone', value)} placeholder="+91 98765 43210" placeholderTextColor={COLORS.muted} keyboardType="number-pad" style={styles.profilePhoneInput} />
                <Text style={styles.contactNote}>✓ गाँव गया · नंबर केवल काम पक्का होने पर साझा होगा</Text>
                <Pressable style={styles.demoAccountButton} onPress={chooseDemoAccount}><Text style={styles.demoAccountButtonText}>डेमो खाता बदलें</Text></Pressable>
                <Pressable style={styles.logoutButton} onPress={() => { void logOut(); }}><Text style={styles.logoutButtonText}>लॉगआउट / दूसरा नंबर</Text></Pressable>
              </View>
              <Pressable style={styles.locationAction} onPress={getCurrentLocation}><Text style={styles.secondaryActionText}>⌖　मेरा गाँव चुनें</Text></Pressable>
              {location && <Text style={styles.fieldHint}>GPS: {location.latitude.toFixed(4)}, {location.longitude.toFixed(4)}</Text>}
              <PrimaryButton title="जानकारी सेव करें" onPress={saveProfile} busy={busy} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {screen !== 'login' && <View style={styles.bottomTabs}>
        <TabButton icon="⌂" label="होम" active={screen === 'home' || screen === 'jobs' || screen === 'workers' || screen === 'availability' || screen === 'requirements' || screen === 'request'} onPress={() => setScreen('home')} />
        <TabButton icon="▤" label="मेरी पोस्ट" active={screen === 'myPosts'} onPress={() => setScreen('myPosts')} />
        <TabButton icon="▣" label="मेरी बुकिंग" active={screen === 'bookings'} onPress={() => setScreen('bookings')} />
        <TabButton icon="●" label="मेरी जानकारी" active={screen === 'profile'} onPress={() => setScreen('profile')} />
      </View>}
      {busy && <View style={styles.busyShade}><ActivityIndicator color="#fff" size="large" /></View>}
    </View>
    </LanguageContext.Provider>
  );
}

function splitSearch(value: string) {
  const villages: Array<[string, string]> = [['मंदसौर', 'मंदसौर'], ['दलौदा', 'दलौदा'], ['पिपलिया', 'पिपलिया'], ['सीतामऊ', 'सीतामऊ'], ['नीमच', 'नीमच'], ['इंदौर', 'इंदौर'], ['mandsaur', 'मंदसौर'], ['daloda', 'दलौदा'], ['pipliya', 'पिपलिया'], ['sitamau', 'सीतामऊ'], ['neemuch', 'नीमच'], ['indore', 'इंदौर']];
  const clean = value.trim().replace(/[.,!?।]/g, ' ');
  const foundVillage = villages.find(([alias]) => clean.toLocaleLowerCase().includes(alias.toLocaleLowerCase()));
  const village = foundVillage?.[1] || '';
  const work = clean
    .replace(foundVillage?.[0] ?? '', ' ')
    .replace(/मुझे|चाहिए|देखना|देखें|ढूँढना|ढूंढना|खोजें|खोजना|पास|में|का|की|के|करने|वाले|वाली|वाला|मज़दूर|मजदूर|कामगार|काम|बताएं|बोलकर|i|need|find|show|near|nearby|workers?|labou?rer?s?|jobs?|work|in|at|around|please|want|looking|for|me/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { work, village };
}

function VoiceResult({ text, onWorkers, onJobs, onRetry }: { text: string; onWorkers: () => void; onJobs: () => void; onRetry: () => void }) {
  return (
    <View style={styles.voiceResult}>
      <Text style={styles.voiceResultLabel}>आपने कहा</Text>
      <Text style={styles.voiceResultText}>“{text}”</Text>
      <Text style={styles.voiceResultQuestion}>अब क्या देखना है?</Text>
      <View style={styles.voiceResultActions}>
        <Pressable style={styles.voiceResultButton} onPress={onWorkers}><Text style={styles.voiceResultButtonText}>मज़दूर देखें</Text></Pressable>
        <Pressable style={styles.voiceResultButton} onPress={onJobs}><Text style={styles.voiceResultButtonText}>काम देखें</Text></Pressable>
      </View>
      <Pressable onPress={onRetry} style={styles.retryVoice}><Text style={styles.retryVoiceText}>फिर से बोलें</Text></Pressable>
    </View>
  );
}

function ActionCard({ title, subtitle, icon, primary, onPress }: { title: string; subtitle: string; icon: string; primary?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.actionCard, primary && styles.actionCardPrimary]}>
      <Text style={[styles.actionIcon, primary && styles.actionIconPrimary]}>{icon}</Text>
      <View style={{ flex: 1 }}><Text style={[styles.actionTitle, primary && styles.actionTitlePrimary]}>{title}</Text>
      <Text style={[styles.actionSub, primary && styles.actionSubPrimary]}>{subtitle}</Text></View>
    </Pressable>
  );
}

function ListingCard({ item, own, requested, onChoose }: { item: Listing; own: boolean; requested: boolean; onChoose: () => void }) {
  const language = useContext(LanguageContext);
  const job = item.kind === 'REQUIREMENT';
  return (
    <View style={styles.listingCard}>
      <View style={styles.workerAvatar}><Text style={styles.workerAvatarText}>{job ? '🌾' : '●'}</Text></View>
      <View style={styles.workerCopy}>
        <Text style={styles.listingName}>{job ? item.workDescription : item.ownerName}</Text>
        <Text style={styles.cardMeta}>{item.village} · {distanceLabel(item.distanceKm, language)} · {shortDate(item.startDate, language)} {language === 'hi' ? 'से' : 'to'} {shortDate(item.endDate, language)}</Text>
        <Text style={styles.listingWage}>{item.dailyWage > 0
          ? (language === 'hi' ? `₹${item.dailyWage.toLocaleString('hi-IN')} प्रति व्यक्ति / दिन` : `₹${item.dailyWage.toLocaleString('en-IN')} per person / day`)
          : (language === 'hi' ? 'मज़दूरी बात करके तय होगी' : 'Wage to be agreed in person')} · {item.peopleCount.toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN')} {job ? (language === 'hi' ? 'लोग चाहिए' : 'people needed') : (language === 'hi' ? 'मज़दूर उपलब्ध' : 'workers available')}</Text>
      </View>
      <Pressable disabled={requested || own} style={[styles.chooseButton, (requested || own) && styles.requestSentButton]} onPress={onChoose}><Text style={styles.chooseText}>{own ? (language === 'hi' ? 'आपकी पोस्ट' : 'Your post') : requested ? (language === 'hi' ? 'भेजा ✓' : 'Sent ✓') : job ? (language === 'hi' ? 'काम पूछें →' : 'Ask about work →') : (language === 'hi' ? 'मज़दूर चुनें →' : 'Choose worker →')}</Text></Pressable>
    </View>
  );
}

function ListingForm({ kind, value, onChange, manualEntry, onManualEntryChange, onConversation, conversationStep, restartRequired, recognizing, heardText, onSubmit, busy }: {
  kind: 'availability' | 'requirements';
  value: ListingFormValue;
  onChange: (field: keyof ListingFormValue, value: string) => void;
  manualEntry: boolean;
  onManualEntryChange: (manual: boolean) => void;
  onConversation: () => void;
  conversationStep: ConversationStep;
  restartRequired: boolean;
  recognizing: boolean;
  heardText: string;
  onSubmit: () => void;
  busy: boolean;
}) {
  const language = useContext(LanguageContext);
  const [dateDraft, setDateDraft] = useState(value.startDate);
  useEffect(() => setDateDraft(value.startDate), [value.startDate]);
  const worker = kind === 'availability';
  const people = Number(value.peopleCount);
  const missing = [
    !value.workDescription.trim() && 'काम', !value.village && 'कहाँ', !value.startDate && 'कब',
    (!Number.isInteger(people) || people < 1 || people > 500) && 'लोगों की संख्या',
  ].filter(Boolean);
  const summary = [
    value.village,
    value.startDate ? shortDate(value.startDate, language) : '',
    value.peopleCount ? `${value.peopleCount} लोग` : '',
  ].filter(Boolean).join(' · ');
  return (
    <View style={styles.card}>
      <View style={styles.requirementIntro}>
        <Text style={styles.voicePromptTitle}>{worker ? 'अपनी उपलब्धता बताएं' : 'मज़दूरों के लिए काम बताएं'}</Text>
        <Text style={styles.voicePromptSub}>{worker ? 'कौन सा काम कर सकते हैं, कहाँ, कब से और कितने लोग?' : 'कौन सा काम, कहाँ, कब से और कितने लोग चाहिए?'}</Text>
      </View>
      <View style={styles.entryModePicker}>
        <Pressable style={[styles.entryModeOption, !manualEntry && styles.entryModeActive]} onPress={() => onManualEntryChange(false)}>
          <Text style={[styles.entryModeText, !manualEntry && styles.entryModeTextActive]}>बोलकर भरें</Text>
        </Pressable>
        <Pressable style={[styles.entryModeOption, manualEntry && styles.entryModeActive]} onPress={() => onManualEntryChange(true)}>
          <Text style={[styles.entryModeText, manualEntry && styles.entryModeTextActive]}>खुद लिखें</Text>
        </Pressable>
      </View>
      {manualEntry ? (
        <View style={styles.manualFields}>
          <Text style={styles.inputLabel}>{worker ? 'कौन सा काम कर सकते हैं?' : 'कौन सा काम करवाना है?'}</Text>
          <TextInput value={value.workDescription} onChangeText={(text) => onChange('workDescription', text)} placeholder={worker ? 'जैसे: खेत की निराई' : 'जैसे: खेत की निराई'} placeholderTextColor="#7b897d" multiline style={styles.manualWorkInput} />
          <Text style={styles.inputLabel}>किस गाँव में?</Text>
          <TextInput value={value.village} onChangeText={(text) => onChange('village', text)} placeholder="गाँव का नाम" placeholderTextColor="#7b897d" style={styles.manualInput} />
          <Text style={styles.inputLabel}>{worker ? 'किस तारीख़ से उपलब्ध हैं?' : 'काम कब से करवाना है?'}</Text>
          <TextInput value={dateDraft} onChangeText={(text) => {
            setDateDraft(text);
            const parsed = extractListingDetails(text, { ...value, workDescription: text }).startDate;
            if (parsed !== value.startDate) onChange('startDate', parsed);
            else if (/^\d{1,2}[/. -]\d{1,2}[/. -]\d{4}$/.test(text.trim())) onChange('startDate', '');
          }} placeholder={language === 'hi' ? 'तारीख़: 04/01/2027 या कल' : 'Date: 04/01/2027 or tomorrow'} placeholderTextColor="#7b897d" style={styles.manualInput} />
          <Text style={styles.inputLabel}>{worker ? 'कितने मज़दूर उपलब्ध हैं?' : 'कितने लोग चाहिए?'}</Text>
          <TextInput value={value.peopleCount} onChangeText={(text) => onChange('peopleCount', text)} placeholder="संख्या लिखें" placeholderTextColor="#7b897d" keyboardType="number-pad" style={styles.manualInput} />
          <Text style={styles.manualHint}>{language === 'hi' ? 'तारीख़ ऐसे लिखें: दिन/महीना/साल, जैसे 04/01/2027। या “कल” लिखें।' : 'Enter day/month/year, for example 04/01/2027, or type “tomorrow”.'}</Text>
        </View>
      ) : <>
      <View style={styles.conversationBox}>
        <Text style={styles.conversationLabel}>{recognizing ? '🎙 आपकी आवाज़ सुन रहा हूँ' : restartRequired ? 'शुरू से भरें' : conversationStep === 'done' ? 'जानकारी भर गई' : conversationStep === 'idle' ? 'बोलकर जानकारी भरें' : 'अब जवाब बोलें'}</Text>
        <Text style={styles.conversationText}>{heardText || 'एक-एक सवाल का जवाब बोलें।'}</Text>
        <Pressable style={styles.conversationButton} onPress={onConversation} disabled={recognizing}>
          <Text style={styles.conversationButtonText}>{recognizing ? 'सुन रहा हूँ…' : conversationStep === 'done' ? 'फिर से भरें　🎙' : 'बोलना शुरू करें　🎙'}</Text>
        </Pressable>
      </View>
      <TextInput
        value={value.workDescription}
        onChangeText={(text) => onChange('workDescription', text)}
        placeholder={worker ? 'जैसे: दलौदा में कल से खेत की निराई के लिए 2 मज़दूर उपलब्ध हैं' : 'जैसे: मंदसौर में 4 जनवरी से घर की दीवार का काम, 3 लोग चाहिए'}
        placeholderTextColor="#7b897d"
        maxLength={500}
        multiline
        textAlignVertical="top"
        style={styles.requirementInput}
        accessibilityLabel={worker ? 'अपनी उपलब्धता लिखें' : 'काम की पूरी जानकारी लिखें'}
      />
      </>}
      <Text style={styles.requirementHelp}>{worker ? 'काम, गाँव, कब से और कितने मज़दूर उपलब्ध हैं—बस इतना बताएं।' : 'क्या काम है, कहाँ करना है, कब करना है और कितने लोग चाहिए।'}</Text>
      {summary ? <View style={styles.requirementSummary}><Text style={styles.requirementSummaryTitle}>समझी गई जानकारी</Text><Text style={styles.requirementSummaryText}>{summary}</Text></View> : null}
      {missing.length > 0 && value.workDescription.trim() ? <Text style={styles.requirementMissing}>अभी यह भी बताएं: {missing.join(', ')}</Text> : null}
      <View style={{ height: 14 }} />
      <PrimaryButton title={worker ? 'मेरी उपलब्धता पोस्ट करें' : 'काम पोस्ट करें'} onPress={onSubmit} busy={busy} />
    </View>
  );
}

function BookingCard({ item, currentUserId, onAccept, onDecline, onCancel }: {
  item: BookingRequest; currentUserId: string; onAccept: () => void; onDecline: () => void; onCancel: () => void;
}) {
  const language = useContext(LanguageContext);
  const received = item.recipientId === currentUserId;
  const otherPhone = received ? item.applicantPhone : item.recipientPhone;
  const statusLabel = item.status === 'CONFIRMED'
    ? (language === 'hi' ? 'काम पक्का' : 'Confirmed')
    : item.status === 'CANCELLED'
      ? (language === 'hi' ? 'रद्द' : 'Cancelled')
      : item.status === 'DECLINED'
        ? (language === 'hi' ? 'मना हुआ' : 'Declined')
        : (language === 'hi' ? 'जवाब बाकी' : 'Awaiting reply');
  const otherName = received ? item.applicantName : item.recipientName;
  const workDate = item.startDate === item.endDate
    ? shortDate(item.startDate, language)
    : `${shortDate(item.startDate, language)} ${language === 'hi' ? 'से' : 'to'} ${shortDate(item.endDate, language)}`;
  const wageLabel = item.dailyWage > 0
    ? `₹${item.dailyWage.toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN')} ${language === 'hi' ? 'प्रति दिन' : 'per day'}`
    : (language === 'hi' ? 'बात करके तय करें' : 'Agree in person');
  return (
    <View style={[styles.bookingCard, item.status === 'CONFIRMED' ? styles.bookingCardConfirmed : item.status === 'PENDING' ? styles.bookingCardPending : styles.bookingCardClosed]}>
      <View style={styles.bookingHeader}>
        <Text style={styles.bookingDirection}>{received ? (language === 'hi' ? 'आपको अनुरोध आया' : 'Request received') : (language === 'hi' ? 'आपने अनुरोध भेजा' : 'You sent a request')}</Text>
        <View style={[styles.bookingStatus, item.status === 'CONFIRMED' ? styles.bookingStatusConfirmed : item.status === 'PENDING' ? styles.bookingStatusPending : styles.bookingStatusClosed]}>
          <Text style={[styles.bookingStatusText, item.status === 'CONFIRMED' ? styles.bookingStatusConfirmedText : item.status === 'PENDING' ? styles.bookingStatusPendingText : styles.bookingStatusClosedText]}>{statusLabel}</Text>
        </View>
      </View>
      <View style={styles.bookingWorkBlock}>
        <Text style={styles.bookingDetailLabel}>{language === 'hi' ? 'काम' : 'Work'}</Text>
        <Text style={styles.bookingWork} numberOfLines={2} ellipsizeMode="tail">{item.workDescription}</Text>
      </View>
      <View style={styles.bookingDetailsGrid}>
        <BookingDetail label={language === 'hi' ? 'गाँव' : 'Village'} value={item.village} />
        <BookingDetail label={language === 'hi' ? 'तारीख़' : 'Date'} value={workDate} />
        <BookingDetail label={language === 'hi' ? 'मज़दूर' : 'Workers'} value={item.peopleCount.toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN')} />
        <BookingDetail label={language === 'hi' ? 'मज़दूरी' : 'Wage'} value={wageLabel} />
      </View>
      <View style={styles.bookingPersonBlock}>
        <Text style={styles.bookingDetailLabel}>{received ? (language === 'hi' ? 'अनुरोध किससे आया' : 'Request from') : (language === 'hi' ? 'आपने किसे भेजा' : 'Sent to')}</Text>
        <Text style={styles.bookingPerson}>{otherName}</Text>
      </View>
      {item.status === 'PENDING' ? received ? (
        <View style={styles.bookingActions}>
          <Pressable style={styles.declineButton} onPress={onDecline}><Text style={styles.declineText}>मना करें</Text></Pressable>
          <Pressable style={[styles.chooseButton, styles.bookingAcceptButton]} onPress={onAccept}><Text style={styles.chooseText}>स्वीकार करें</Text></Pressable>
        </View>
      ) : <Pressable style={styles.cancelLink} onPress={onCancel}><Text style={styles.cancelLinkText}>अनुरोध वापस लें</Text></Pressable>
        : item.status === 'CONFIRMED' ? (
          <><Text style={styles.bookingNext}>{language === 'hi' ? 'दोनों की पुष्टि हो गई। अब आप एक-दूसरे से बात कर सकते हैं।' : 'Both sides confirmed. You can contact each other now.'}</Text>{otherPhone ? <Pressable style={styles.callButton} onPress={() => { void Linking.openURL(`tel:${otherPhone}`).catch(() => showAlert('फोन नहीं खुला', 'नंबर को अपनी फ़ोन ऐप में लिखें।')); }}><Text style={styles.callButtonText}>☎　{language === 'hi' ? 'फोन करें' : 'Call'} · {otherPhone}</Text></Pressable> : <Text style={styles.contactNote}>{language === 'hi' ? 'दूसरे demo खाते में फोन नंबर नहीं है।' : 'The other demo account has no phone number.'}</Text>}<Pressable style={styles.cancelLink} onPress={onCancel}><Text style={styles.cancelLinkText}>काम रद्द करें</Text></Pressable></>
        ) : <Text style={styles.bookingNext}>{item.cancellationReason || (item.status === 'CANCELLED' ? (language === 'hi' ? 'यह काम रद्द कर दिया गया।' : 'This work was cancelled.') : (language === 'hi' ? 'यह अनुरोध स्वीकार नहीं हुआ।' : 'This request was declined.'))}</Text>}
    </View>
  );
}

function BookingDetail({ label, value }: { label: string; value: string }) {
  return <View style={styles.bookingDetailTile}><Text style={styles.bookingDetailLabel}>{label}</Text><Text style={styles.bookingDetailValue}>{value}</Text></View>;
}

function Field({ label, value, onChangeText, placeholder, keyboardType, multiline }: {
  label: string; value: string; onChangeText: (value: string) => void; placeholder?: string;
  keyboardType?: 'default' | 'number-pad' | 'numbers-and-punctuation'; multiline?: boolean;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        keyboardType={keyboardType ?? 'default'}
        multiline={multiline}
        style={[styles.input, multiline && styles.textArea]}
      />
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.detailRow}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>;
}

function Pill({ text, green = false }: { text: string; green?: boolean }) {
  return <View style={[styles.pill, green && styles.pillGreen]}><Text style={[styles.pillText, green && styles.pillTextGreen]}>{text}</Text></View>;
}

function PrimaryButton({ title, onPress, busy }: { title: string; onPress: () => void; busy?: boolean }) {
  return <Pressable disabled={busy} onPress={onPress} style={[styles.primaryButton, busy && styles.disabledButton]}><Text style={styles.primaryText}>{title}</Text></Pressable>;
}

function SegmentButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.segmentButton, active && styles.segmentButtonActive]}><Text style={[styles.segmentText, active && styles.segmentTextActive]}>{label}</Text></Pressable>;
}

function TabButton({ icon, label, active, onPress }: { icon: string; label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.tabButton, active && styles.tabButtonActive]}><Text style={[styles.tabIcon, active && styles.tabTextActive]}>{icon}</Text><Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text></Pressable>;
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return <View style={styles.emptyState}><View style={styles.emptyIcon}><Text style={styles.emptyGlyph}>⌕</Text></View><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyBody}>{body}</Text></View>;
}

function Loading() {
  return <View style={styles.loading}><ActivityIndicator color={COLORS.green} /><Text style={styles.loadingText}>जानकारी ला रहे हैं…</Text></View>;
}

const COLORS = {
  green: '#176b4b', deep: '#12563d', ink: '#17251c', muted: '#68756b', line: '#e1e8e0',
  paper: '#f5f7f3', mint: '#e9f3e8', white: '#ffffff', amber: '#fff4de',
};

const styles = StyleSheet.create({
  app: { flex: 1, paddingTop: Platform.OS === 'android' ? 28 : 0, paddingBottom: Platform.OS === 'android' ? 18 : 0, backgroundColor: COLORS.paper },
  topbar: { height: 62, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.green },
  logoText: { color: '#fff', fontSize: 21, fontWeight: '800' },
  brandName: { color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  locationPill: { maxWidth: 148, minHeight: 36, paddingHorizontal: 5, alignItems: 'flex-end', justifyContent: 'center' },
  locationPin: { color: COLORS.green, fontSize: 19, fontWeight: '700' },
  locationText: { flexShrink: 1, color: COLORS.muted, fontSize: 11 },
  villageText: { flexShrink: 1, color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  listenButton: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f6f8f5' },
  listenIcon: { color: COLORS.green, fontSize: 19, fontWeight: '800' },
  main: { flex: 1 },
  content: { paddingHorizontal: 15, paddingTop: 16, paddingBottom: 24 },
  backButton: { marginBottom: 6, alignSelf: 'flex-start', paddingVertical: 5 },
  backText: { color: COLORS.green, fontSize: 14, fontWeight: '700' },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 },
  headingCopy: { flex: 1 },
  pageTitle: { color: COLORS.ink, fontSize: 27, fontWeight: '800', lineHeight: 36 },
  subheading: { marginTop: 3, color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  welcomeCard: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line, borderRadius: 17, padding: 14, marginBottom: 12 },
  welcomeCircle: { height: 46, width: 46, borderRadius: 16, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center' },
  welcomeEmoji: { fontSize: 11, color: COLORS.green, fontWeight: '800' },
  welcomeTitle: { color: COLORS.ink, fontSize: 15, fontWeight: '800' },
  welcomeSub: { marginTop: 2, color: COLORS.muted, fontSize: 11 },
  homeGrid: { gap: 12, marginVertical: 3 },
  actionCard: { minHeight: 100, flexDirection: 'row', alignItems: 'center', gap: 15, borderWidth: 1, borderColor: '#d9e5d9', borderRadius: 24, paddingHorizontal: 18, paddingVertical: 16, backgroundColor: COLORS.white },
  actionCardPrimary: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  actionIcon: { color: COLORS.green, fontSize: 24, fontWeight: '700', width: 34, textAlign: 'center' },
  actionIconPrimary: { color: '#fff' },
  actionTitle: { color: COLORS.ink, fontSize: 19, fontWeight: '800' },
  actionTitlePrimary: { color: '#fff' },
  actionSub: { color: COLORS.muted, fontSize: 13, marginTop: 4 },
  actionSubPrimary: { color: '#e2f1e6' },
  actionArrow: { position: 'absolute', right: 17, top: 41, fontSize: 20, color: COLORS.green, fontWeight: '800' },
  voiceHome: { borderWidth: 1, borderColor: '#c7d9c7', borderRadius: 16, padding: 14, backgroundColor: COLORS.white, marginTop: 12 },
  voiceHomeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  voiceHomeTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  voiceHomeSub: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  micButton: { width: 45, height: 45, borderRadius: 14, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  micText: { fontSize: 20, color: '#fff' },
  homeSearchInput: { height: 45, marginTop: 10, paddingHorizontal: 13, borderRadius: 11, borderWidth: 1, borderColor: COLORS.line, backgroundColor: '#fff', color: COLORS.ink, fontSize: 13 },
  homeSearchButton: { height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.mint, marginTop: 8 },
  homeSearchButtonText: { color: COLORS.green, fontSize: 13, fontWeight: '800' },
  infoStrip: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', borderRadius: 15, padding: 13, backgroundColor: '#fff7e8', borderWidth: 1, borderColor: '#edd9aa', marginTop: 15 },
  infoIcon: { color: '#806019', fontSize: 14, fontWeight: '900' },
  infoText: { flex: 1, color: '#6e5019', fontSize: 11, lineHeight: 17 },
  listTools: { position: 'relative', zIndex: 2, backgroundColor: COLORS.paper, paddingBottom: 10 },
  searchBox: { height: 52, borderWidth: 1, borderColor: '#c7d9c7', backgroundColor: COLORS.white, borderRadius: 14, paddingLeft: 12, paddingRight: 5, flexDirection: 'row', alignItems: 'center', gap: 6 },
  searchIcon: { color: COLORS.green, fontSize: 24, width: 25 },
  searchInput: { flex: 1, minWidth: 0, color: COLORS.ink, fontSize: 13 },
  searchMic: { width: 41, height: 41, borderRadius: 12, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  searchMicText: { color: '#fff', fontSize: 18 },
  quickActions: { marginTop: 9 },
  quickAction: { minHeight: 57, flexDirection: 'row', gap: 9, alignItems: 'center', paddingHorizontal: 11, paddingVertical: 9, borderWidth: 1, borderColor: '#cbdcc9', borderRadius: 13, backgroundColor: COLORS.white },
  quickIcon: { width: 30, height: 30, borderRadius: 9, textAlign: 'center', textAlignVertical: 'center', color: COLORS.green, fontSize: 20, fontWeight: '700', backgroundColor: COLORS.mint },
  quickTitle: { color: COLORS.green, fontSize: 14, fontWeight: '800' },
  quickSub: { color: COLORS.muted, fontSize: 12, marginTop: 3 },
  quickArrow: { color: COLORS.green, fontSize: 22, fontWeight: '700' },
  list: { gap: 9 },
  listingCard: { minHeight: 92, padding: 12, borderRadius: 20, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, flexDirection: 'row', alignItems: 'center', gap: 10 },
  myPostCard: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, gap: 8 },
  myPostTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  myPostTitle: { color: COLORS.ink, fontSize: 19, lineHeight: 27, fontWeight: '800' },
  myPostMeta: { color: COLORS.muted, fontSize: 15, lineHeight: 22 },
  myPostNote: { color: COLORS.muted, fontSize: 14, lineHeight: 21 },
  myPostMatchButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 13, backgroundColor: COLORS.green, marginTop: 4 },
  myPostMatchText: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  workerAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#d5e9d5', alignItems: 'center', justifyContent: 'center' },
  workerAvatarText: { color: '#27613f', fontSize: 20, fontWeight: '800' },
  workerCopy: { flex: 1, minWidth: 0 },
  cardTopLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 20, backgroundColor: COLORS.mint },
  pillGreen: { backgroundColor: '#d9efdb' },
  pillText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  pillTextGreen: { color: COLORS.deep },
  distance: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  listingName: { color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  cardMeta: { color: COLORS.muted, fontSize: 13, marginTop: 5, lineHeight: 19 },
  listingBottom: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 11 },
  listingDates: { color: COLORS.muted, fontSize: 10 },
  listingWage: { color: COLORS.ink, fontSize: 14, fontWeight: '800', marginTop: 5, lineHeight: 20 },
  wageSmall: { color: COLORS.muted, fontSize: 10, fontWeight: '500' },
  chooseButton: { minWidth: 98, minHeight: 46, paddingHorizontal: 10, borderRadius: 12, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  requestSentButton: { backgroundColor: '#7a9382' },
  chooseText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  moreButton: { height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#cbdacb', borderRadius: 12, backgroundColor: COLORS.white, marginTop: 10 },
  moreButtonText: { color: COLORS.green, fontWeight: '800' },
  card: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, marginBottom: 10 },
  cardEyebrow: { color: COLORS.green, fontSize: 11, fontWeight: '800', marginBottom: 6 },
  requestTitle: { color: COLORS.ink, fontSize: 22, fontWeight: '800' },
  detailRows: { gap: 9, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  detailLabel: { color: COLORS.muted, fontSize: 11 },
  detailValue: { color: COLORS.ink, fontSize: 11, fontWeight: '700', textAlign: 'right', flex: 1 },
  countControl: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  stepButton: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.mint },
  stepText: { color: COLORS.green, fontSize: 18, fontWeight: '800' },
  peopleCount: { minWidth: 20, textAlign: 'center', color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  notice: { backgroundColor: COLORS.amber, borderRadius: 11, padding: 10, marginVertical: 14 },
  noticeText: { color: '#6e5019', fontSize: 11, lineHeight: 17 },
  primaryButton: { minHeight: 46, paddingHorizontal: 15, borderRadius: 12, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  disabledButton: { opacity: 0.7 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  voicePrompt: { alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 175, padding: 16, borderWidth: 1, borderColor: '#bdd7bd', borderRadius: 18, backgroundColor: '#e2f1e2' },
  formMic: { width: 50, height: 50, borderRadius: 25, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  formMicText: { color: '#fff', fontSize: 21 },
  requirementIntro: { marginBottom: 12 },
  entryModePicker: { flexDirection: 'row', gap: 8, padding: 5, borderRadius: 14, backgroundColor: '#e8f1e8', marginBottom: 14 },
  entryModeOption: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 11, paddingHorizontal: 8 },
  entryModeActive: { backgroundColor: COLORS.green },
  entryModeText: { color: COLORS.green, fontSize: 16, fontWeight: '800' },
  entryModeTextActive: { color: COLORS.white },
  manualFields: { gap: 9 },
  manualInput: { minHeight: 54, borderRadius: 12, borderWidth: 2, borderColor: '#b8d0b8', paddingHorizontal: 14, color: COLORS.ink, backgroundColor: '#fff', fontSize: 18 },
  manualWorkInput: { minHeight: 88, borderRadius: 12, borderWidth: 2, borderColor: '#b8d0b8', paddingHorizontal: 14, paddingTop: 12, color: COLORS.ink, backgroundColor: '#fff', fontSize: 18, textAlignVertical: 'top' },
  manualHint: { color: COLORS.muted, fontSize: 14, lineHeight: 21, marginTop: 2 },
  conversationBox: { padding: 17, borderRadius: 17, backgroundColor: '#e2f1e2', borderWidth: 2, borderColor: '#a9c9a9', marginBottom: 14 },
  conversationLabel: { color: COLORS.green, fontSize: 16, fontWeight: '800' },
  conversationText: { color: COLORS.ink, fontSize: 21, fontWeight: '800', lineHeight: 30, marginTop: 8 },
  conversationButton: { minHeight: 60, borderRadius: 14, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center', marginTop: 14, paddingHorizontal: 15 },
  conversationButtonText: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  confirmationCard: { padding: 18, borderRadius: 18, borderWidth: 2, borderColor: '#a9c9a9', backgroundColor: '#fff', marginBottom: 18 },
  confirmationTitle: { color: COLORS.ink, fontSize: 22, lineHeight: 30, fontWeight: '900' },
  confirmationSummary: { color: COLORS.ink, fontSize: 18, lineHeight: 27, fontWeight: '600', marginTop: 10 },
  confirmationHint: { color: COLORS.green, fontSize: 16, lineHeight: 23, fontWeight: '800', marginTop: 12 },
  confirmationYes: { minHeight: 58, borderRadius: 14, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginTop: 12 },
  confirmationYesText: { color: COLORS.white, fontSize: 18, fontWeight: '900' },
  confirmationEdit: { minHeight: 54, borderRadius: 14, borderWidth: 1, borderColor: '#a9c9a9', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginTop: 10 },
  confirmationEditText: { color: COLORS.green, fontSize: 16, fontWeight: '800' },
  requirementInputWrap: { position: 'relative' },
  requirementInput: { minHeight: 230, paddingHorizontal: 17, paddingTop: 16, paddingBottom: 68, borderRadius: 16, borderWidth: 2, borderColor: '#b8d0b8', color: COLORS.ink, backgroundColor: '#fff', fontSize: 19, lineHeight: 29 },
  requirementMic: { position: 'absolute', right: 11, bottom: 11, width: 48, height: 48, borderRadius: 14, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  requirementMicText: { color: '#fff', fontSize: 21 },
  requirementHelp: { color: COLORS.muted, fontSize: 15, lineHeight: 23, marginTop: 11 },
  requirementSummary: { padding: 15, borderRadius: 14, borderWidth: 1, borderColor: '#b8d0b8', backgroundColor: COLORS.mint, marginTop: 14 },
  requirementSummaryTitle: { color: COLORS.green, fontSize: 15, fontWeight: '800' },
  requirementSummaryText: { color: COLORS.ink, fontSize: 16, lineHeight: 24, marginTop: 6 },
  requirementMissing: { color: '#805a15', fontSize: 13, fontWeight: '700', lineHeight: 19, marginTop: 9 },
  formInstruction: { color: COLORS.ink, fontSize: 14, lineHeight: 21, marginTop: 12, fontWeight: '600' },
  voicePromptTitle: { color: COLORS.ink, fontSize: 17, fontWeight: '800' },
  voicePromptSub: { color: '#435b48', fontSize: 15, marginTop: 6, textAlign: 'center', lineHeight: 22 },
  fieldWrap: { marginTop: 12, flex: 1 },
  inputLabel: { color: COLORS.ink, fontSize: 14, fontWeight: '700', marginBottom: 6 },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 13, color: COLORS.ink, backgroundColor: '#fff', fontSize: 16 },
  textArea: { minHeight: 68, paddingTop: 10, textAlignVertical: 'top' },
  fieldHint: { color: COLORS.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
  formColumns: { flexDirection: 'row', gap: 10 },
  dateChoices: { flexDirection: 'row', gap: 6, marginTop: 8 },
  dateChoice: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: '#cbdcc9', backgroundColor: COLORS.white, paddingHorizontal: 4 },
  dateChoiceActive: { backgroundColor: COLORS.mint, borderColor: COLORS.green },
  dateChoiceText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  dateChoiceTextActive: { color: COLORS.green },
  segment: { flexDirection: 'row', gap: 5, padding: 5, borderRadius: 14, backgroundColor: '#e6efe5', marginBottom: 12 },
  segmentButton: { flex: 1, minHeight: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 3 },
  segmentButtonActive: { backgroundColor: COLORS.green, elevation: 2 },
  segmentText: { color: '#46564a', fontSize: 12, fontWeight: '700' },
  segmentTextActive: { color: COLORS.white, fontWeight: '800' },
  bookingCard: { padding: 12, borderRadius: 15, borderWidth: 1, borderLeftWidth: 5, borderColor: COLORS.line, backgroundColor: COLORS.white, marginBottom: 10, gap: 6, elevation: 2, shadowColor: '#162a1d', shadowOpacity: 0.08, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  bookingCardPending: { borderLeftColor: '#d28a17' },
  bookingCardConfirmed: { borderLeftColor: COLORS.green },
  bookingCardClosed: { borderLeftColor: '#a74638' },
  bookingToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  bookingTotal: { color: COLORS.muted, fontSize: 14, fontWeight: '700' },
  bookingRefresh: { minHeight: 40, paddingHorizontal: 12, borderRadius: 11, borderWidth: 1, borderColor: '#cbdacb', backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  bookingRefreshText: { color: COLORS.green, fontSize: 14, fontWeight: '800' },
  bookingHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  bookingDirection: { flex: 1, color: COLORS.green, fontSize: 11, fontWeight: '800' },
  bookingStatus: { borderRadius: 16, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: '#edf0ed' },
  bookingStatusConfirmed: { backgroundColor: '#dceedd' },
  bookingStatusPending: { backgroundColor: '#fff0cf' },
  bookingStatusClosed: { backgroundColor: '#f8e7e4' },
  bookingStatusText: { color: COLORS.muted, fontSize: 10, fontWeight: '800' },
  bookingStatusConfirmedText: { color: COLORS.green },
  bookingStatusPendingText: { color: '#85510b' },
  bookingStatusClosedText: { color: '#8e3327' },
  bookingWorkBlock: { gap: 3 },
  bookingDetailLabel: { color: '#526357', fontSize: 11, lineHeight: 15, fontWeight: '800' },
  bookingWork: { color: COLORS.ink, fontSize: 15, lineHeight: 20, fontWeight: '800' },
  bookingDetailsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 },
  bookingDetailTile: { width: '48%', minHeight: 52, justifyContent: 'center', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 10, backgroundColor: '#f0f6ef' },
  bookingDetailValue: { color: COLORS.ink, fontSize: 13, lineHeight: 18, fontWeight: '800', marginTop: 2 },
  bookingPersonBlock: { borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 7, gap: 2 },
  bookingMeta: { color: COLORS.muted, fontSize: 11, lineHeight: 15 },
  bookingFacts: { color: COLORS.ink, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  bookingPerson: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  bookingNext: { color: COLORS.muted, fontSize: 11, lineHeight: 15 },
  bookingOther: { color: COLORS.ink, fontSize: 13, fontWeight: '700', marginTop: 10, lineHeight: 19 },
  contactNote: { color: COLORS.green, fontSize: 12, lineHeight: 18, marginTop: 10 },
  bookingActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  bookingAcceptButton: { flex: 1 },
  declineButton: { height: 43, flex: 1, borderWidth: 1, borderColor: '#bdc9bd', borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8faf7' },
  declineText: { color: '#37483b', fontSize: 13, fontWeight: '800' },
  cancelLink: { alignSelf: 'flex-start', paddingVertical: 7 },
  cancelLinkText: { color: '#8e3327', fontSize: 11, fontWeight: '700' },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 8 },
  profileIdentityCard: { minHeight: 102, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, marginBottom: 12 },
  profileDetailsCard: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, marginBottom: 12 },
  loginCard: { padding: 20, borderRadius: 20, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, gap: 11 },
  loginIntro: { color: COLORS.muted, fontSize: 15, lineHeight: 22, marginBottom: 4 },
  loginInput: { minHeight: 54, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 14, color: COLORS.ink, backgroundColor: '#fff', fontSize: 18 },
  loginDisclaimer: { color: '#805a15', fontSize: 13, lineHeight: 19, marginTop: 3 },
  loginDemoAccounts: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: '#cbdacb', backgroundColor: '#fff' },
  loginDemoAccountsText: { color: COLORS.green, fontSize: 14, fontWeight: '800' },
  logoutButton: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 10, paddingHorizontal: 13, borderRadius: 11, borderWidth: 1, borderColor: '#d8c3bf', backgroundColor: '#fff8f6' },
  logoutButtonText: { color: '#8e3327', fontSize: 14, fontWeight: '800' },
  languageOptions: { flexDirection: 'row', gap: 10, marginTop: 8, marginBottom: 16 },
  languageOption: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: '#fff' },
  languageOptionActive: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  languageOptionText: { color: COLORS.green, fontSize: 16, fontWeight: '800' },
  languageOptionTextActive: { color: COLORS.white },
  profileFieldLabel: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  profilePhoneInput: { color: COLORS.ink, fontSize: 17, paddingHorizontal: 0, paddingVertical: 7 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: '#dceedd' },
  avatarText: { color: '#27613f', fontSize: 24, fontWeight: '800' },
  profileName: { color: COLORS.ink, fontSize: 19, fontWeight: '800' },
  profileCaption: { color: COLORS.muted, fontSize: 12, marginTop: 3 },
  demoAccountButton: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, backgroundColor: '#f4f7f3', marginBottom: 3 },
  demoAccountButtonText: { color: COLORS.green, fontSize: 10, fontWeight: '700' },
  phoneRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, borderTopWidth: 1, borderTopColor: COLORS.line, marginTop: 14, paddingTop: 13 },
  phoneLabel: { color: COLORS.muted, fontSize: 11 },
  phoneValue: { color: COLORS.green, fontSize: 10, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  callButton: { minHeight: 40, paddingHorizontal: 11, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.mint, marginTop: 10 },
  callButtonText: { color: COLORS.green, fontSize: 11, fontWeight: '800' },
  secondaryAction: { height: 42, marginTop: 13, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.mint },
  locationAction: { alignSelf: 'flex-start', minHeight: 42, paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: '#cbdacb', alignItems: 'center', justifyContent: 'center', marginBottom: 13, backgroundColor: COLORS.white },
  secondaryActionText: { color: COLORS.green, fontSize: 12, fontWeight: '800' },
  bottomTabs: { height: 68, flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingTop: 5, paddingBottom: 6, borderTopWidth: 1, borderTopColor: COLORS.line, backgroundColor: COLORS.white },
  tabButton: { flex: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center', gap: 1 },
  tabButtonActive: { backgroundColor: COLORS.mint },
  tabIcon: { color: COLORS.muted, fontSize: 20, lineHeight: 22, fontWeight: '700' },
  tabText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  tabTextActive: { color: COLORS.green, fontWeight: '800' },
  emptyState: { minHeight: 205, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 25 },
  emptyIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center', marginBottom: 9 },
  emptyGlyph: { color: COLORS.green, fontSize: 27 },
  emptyTitle: { color: COLORS.ink, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyBody: { color: COLORS.muted, fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 7 },
  loading: { minHeight: 170, justifyContent: 'center', alignItems: 'center', gap: 9 },
  loadingText: { color: COLORS.muted, fontSize: 11 },
  errorBox: { padding: 11, backgroundColor: '#fff1ef', borderWidth: 1, borderColor: '#edc6bf', borderRadius: 12, marginBottom: 10 },
  errorText: { color: '#8e3327', fontSize: 11, lineHeight: 17 },
  voiceResult: { marginTop: 14, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: '#cbdcc9', backgroundColor: COLORS.white },
  voiceResultLabel: { color: COLORS.green, fontSize: 13, fontWeight: '800' },
  voiceResultText: { color: COLORS.ink, fontSize: 16, lineHeight: 24, marginTop: 6 },
  voiceResultQuestion: { color: COLORS.muted, fontSize: 13, marginTop: 12, marginBottom: 8 },
  voiceResultActions: { flexDirection: 'row', gap: 8 },
  voiceResultButton: { flex: 1, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  voiceResultButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  retryVoice: { alignSelf: 'center', padding: 10, marginTop: 4 },
  retryVoiceText: { color: COLORS.green, fontSize: 13, fontWeight: '700' },
  heardLine: { color: COLORS.green, fontSize: 13, paddingTop: 7 },
  busyShade: { position: 'absolute', top: 0, bottom: 62, left: 0, right: 0, backgroundColor: '#17251c28', alignItems: 'center', justifyContent: 'center' },
});
