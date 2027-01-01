export function shortDate(value: string, language: 'hi' | 'en' = 'hi') {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' }).format(date);
}

export function dateAfter(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

export function distanceLabel(value: number | null, language: 'hi' | 'en' = 'hi') {
  if (value === null) return language === 'hi' ? 'दूरी उपलब्ध नहीं' : 'Distance unavailable';
  return `${value.toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN', { maximumFractionDigits: 1 })} ${language === 'hi' ? 'किमी' : 'km'}`;
}
