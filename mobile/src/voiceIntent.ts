export type VoiceSearchDestination = 'jobs' | 'workers' | null;

export function voiceSearchDestination(value: string): VoiceSearchDestination {
  const text = value.toLocaleLowerCase().replace(/[.,!?।]/g, ' ').replace(/\s+/g, ' ').trim();
  const asksForSomething = /चाहिए|चाहिये|ढूँढ|ढूंढ|खोज|देख|need|want|looking|find|hire|करवाना|करवाने/i.test(text);
  const asksForWorkers = /मज़?दूर|श्रमिक|लेबर|workers?|labou?rer?s?/i.test(text);
  const asksForWork = /काम|नौकरी|रोज़?गार|jobs?|\bwork\b/i.test(text);

  if (asksForWorkers && asksForSomething) return 'workers';
  if (/काम\s*करवा(?:ना|ने)/i.test(text)) return 'workers';
  if (asksForWork && asksForSomething) return 'jobs';
  return null;
}
