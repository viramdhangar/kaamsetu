import { dateAfter } from './format';

type EditableListing = {
  workDescription: string;
  village: string;
  startDate: string;
  duration: string;
  peopleCount: string;
  dailyWage: string;
};

const numberWords: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5,
  छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15,
  सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19, बीस: 20,
  तीस: 30, चालीस: 40, पचास: 50, सौ: 100,
};

const places = [
  ['दलौदा', 'दलौदा'], ['दलोदा', 'दलौदा'], ['daloda', 'दलौदा'],
  ['पिपलिया', 'पिपलिया'], ['पिपलिया मंडी', 'पिपलिया'], ['pipliya', 'पिपलिया'],
  ['मंदसौर', 'मंदसौर'], ['mandsaur', 'मंदसौर'],
  ['सीतामऊ', 'सीतामऊ'], ['sitamau', 'सीतामऊ'],
  ['नीमच', 'नीमच'], ['neemuch', 'नीमच'],
  ['इंदौर', 'इंदौर'], ['indore', 'इंदौर'],
] as const;

function devanagariDigits(value: string) {
  return value.replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
}

function parseNumber(value: string | undefined) {
  if (!value) return undefined;
  const normalized = devanagariDigits(value).replace(/,/g, '').trim().toLowerCase();
  const digits = Number(normalized);
  if (Number.isFinite(digits) && normalized !== '') return digits;
  const words = normalized.split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  let result = 0;
  for (const word of words) {
    const number = numberWords[word];
    if (number === undefined) continue;
    if (number === 100) result = (result || 1) * 100;
    else result += number;
  }
  return result > 0 ? result : undefined;
}

function findVillage(transcript: string, fallback: string) {
  const lower = transcript.toLowerCase();
  const match = places.find(([alias]) => lower.includes(alias.toLowerCase()));
  if (match) return match[1];
  const namedVillage = transcript.match(/(?:गाँव|गांव|गाव|village|gaon|gaav)\s*(?:(?:का|ka)\s*(?:नाम|naam)\s*)?[:：]?\s*([\p{L}]+(?:\s+[\p{L}]+){0,2}?)(?=\s+(?:में|मे|me|के|से|और|काम|kaam|तारीख|in|from|on)(?:\s|$)|[,.!?]|$)/iu);
  return namedVillage?.[1]?.trim() ?? fallback;
}

function findStartDate(transcript: string, fallback: string) {
  const lower = devanagariDigits(transcript).toLowerCase();
  if (/\bday after tomorrow\b/.test(lower)) return dateAfter(2);
  if (/\btomorrow\b/.test(lower)) return dateAfter(1);
  if (/\btoday\b/.test(lower)) return dateAfter(0);
  if (/\baaj\b/.test(lower)) return dateAfter(0);
  if (/परसों/.test(lower)) return dateAfter(2);
  if (/कल/.test(lower)) return dateAfter(1);
  if (/आज/.test(lower)) return dateAfter(0);

  const numericDate = lower.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (numericDate) {
    const [, year, month, day] = numericDate;
    const date = new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0);
    if (date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)) {
      const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
      return localDate.toISOString().slice(0, 10);
    }
    return fallback;
  }

  const indianNumericDate = lower.match(/\b(\d{1,2})[/. -](\d{1,2})[/. -](20\d{2})\b/);
  if (indianNumericDate) {
    const [, day, month, year] = indianNumericDate;
    const date = new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0);
    if (date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)) {
      const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
      return localDate.toISOString().slice(0, 10);
    }
    return fallback;
  }

  const months: Record<string, number> = {
    जनवरी: 0, फरवरी: 1, मार्च: 2, अप्रैल: 3, मई: 4, जून: 5,
    जुलाई: 6, अगस्त: 7, सितंबर: 8, अक्टूबर: 9, नवंबर: 10, दिसंबर: 11,
  };
  const englishMonths: Record<string, number> = {
    january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
    july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  };
  const englishMatch = lower.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/);
  if (englishMatch) {
    const day = Number(englishMatch[1]);
    let year = new Date().getFullYear();
    let date = new Date(year, englishMonths[englishMatch[2]], day, 12, 0, 0);
    if (date < new Date()) date = new Date(++year, englishMonths[englishMatch[2]], day, 12, 0, 0);
    if (date.getDate() !== day) return fallback;
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return localDate.toISOString().slice(0, 10);
  }
  const monthPattern = Object.keys(months).join('|');
  const match = lower.match(new RegExp(`(\\d{1,2}|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस)\\s*(${monthPattern})`));
  if (!match) return fallback;
  const day = parseNumber(match[1]);
  if (!day || day > 31) return fallback;
  let year = new Date().getFullYear();
  let date = new Date(year, months[match[2]], day, 12, 0, 0);
  if (date < new Date()) {
    year += 1;
    date = new Date(year, months[match[2]], day, 12, 0, 0);
  }
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

export function extractListingDetails(transcript: string, current: EditableListing): EditableListing {
  const normalized = devanagariDigits(transcript).toLowerCase();
  const peopleMatch = normalized.match(/(\d{1,3}|एक|दो|तीन|चार|पांच|पाँच|छह|छः|सात|आठ|नौ|दस|ग्यारह|बारह|तेरह|चौदह|पंद्रह|सोलह|सत्रह|अठारह|उन्नीस|बीस|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\s*(?:लोग(?:ों)?|मज़दूर|मजदूर|कामगार|व्यक्ति|log(?:on)?|aadmi|people|workers?|labou?rer?s?|persons?)/);
  const wageMatch = normalized.match(/(?:₹\s*|रुपये?\s*|रुपए\s*)((?:\d[\d,]*|[\u0900-\u097F ]{1,20}))/u)
    ?? normalized.match(/((?:\d[\d,]*|एक|दो|तीन|चार|पांच|पाँच|सौ)(?:\s+(?:सौ|रुपये?|रुपए))?)\s*(?:रुपये|रुपए|रुपया)/u)
    ?? normalized.match(/((?:\d[\d,]*|एक|दो|तीन|चार|पांच|पाँच|सौ)(?:\s+(?:सौ|एक|दो|तीन|चार|पांच|पाँच))?)\s*(?:रोज़|रोज|हर\s*दिन|प्रति\s*दिन)/u)
    ?? normalized.match(/((?:\d[\d,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty))\s*(?:per\s*(?:person\s*)?day|a\s*day|daily)/u);
  const durationMatch = normalized.match(/(\d{1,2}|एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ग्यारह|बारह|पंद्रह|बीस)\s*(?:दिनों\s*के\s*लिए|दिन\s*के\s*लिए|दिन\s*तक|दिन)/);
  const people = parseNumber(peopleMatch?.[1]);
  const wage = parseNumber(wageMatch?.[1]);
  const duration = parseNumber(durationMatch?.[1]);

  return {
    ...current,
    workDescription: transcript.trim(),
    village: findVillage(transcript, current.village),
    startDate: findStartDate(transcript, current.startDate),
    peopleCount: people && people <= 500 ? String(people) : current.peopleCount,
    dailyWage: wage && wage <= 100000 ? String(wage) : current.dailyWage,
    duration: duration && duration <= 90 ? String(duration) : current.duration,
  };
}

export function cleanWorkDescription(transcript: string) {
  const peopleCount = '(?:\\d{1,3}|एक|दो|तीन|चार|पांच|पाँच|छह|छः|सात|आठ|नौ|दस|ग्यारह|बारह|तेरह|चौदह|पंद्रह|सोलह|सत्रह|अठारह|उन्नीस|बीस|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)';
  const peopleUnit = '(?:लोग(?:ों)?|मज़दूर|मजदूर|कामगार|व्यक्ति|log(?:on)?|aadmi|people|workers?|labou?rer?s?|persons?)';
  return transcript
    .replace(/(?:गाँव|गांव|गाव|village|gaon|gaav)\s*(?:(?:का|ka)\s*(?:नाम|naam)\s*)?[:：]?\s*[\p{L}]+(?:\s+[\p{L}]+){0,2}?\s*(?:में|मे|me)(?=\s|$|[,.!?।])/giu, ' ')
    .replace(/(?:काम\s*शुरू|kaam\s*shuru|work\s*(?:starts?|begins?))\s*(?:आज|aaj|कल|kal|today|tomorrow)?/giu, ' ')
    .replace(/(?:आज|aaj|कल|kal|परसों|today|tomorrow)\s*(?:से|को|from)?/giu, ' ')
    .replace(new RegExp(`${peopleCount}\\s*${peopleUnit}\\s*(?:चाहिए|चाहिये|chahiye|chaahiye|needed)?`, 'giu'), ' ')
    .replace(/(?:अनुमानित\s*)?(?:मज़दूरी|मजदूरी|wage|rate)\s*(?:है|हैं|is)?\s*[:：]?\s*(?:₹|rs\.?\s*)?\d[\d,]*(?:\s*(?:रुपये?|रुपए|rupees?))?(?:\s*(?:प्रति|per)\s*(?:व्यक्ति|person)?\s*(?:दिन|day)|\s*(?:रोज़|रोज|daily))?/giu, ' ')
    .replace(/(?:₹|rs\.?\s*)\d[\d,]*(?:\s*(?:रुपये?|रुपए|rupees?))?(?:\s*(?:प्रति|per)\s*(?:व्यक्ति|person)?\s*(?:दिन|day)|\s*(?:रोज़|रोज|daily))?/giu, ' ')
    .replace(/\d[\d,]*\s*(?:रुपये?|रुपए|rupees?)/giu, ' ')
    .replace(/\d[\d,]*\s*(?:per\s*day|daily)\b/giu, ' ')
    .replace(/है|हैं|चाहिए|चाहिये/gu, ' ')
    .replace(/\b(?:hai|hain|chahiye|chaahiye|mujhe|mujhko|please|need)\b/giu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:।.!?-]+|[\s,;:।.!?-]+$/g, '')
    .trim() || transcript.trim();
}
