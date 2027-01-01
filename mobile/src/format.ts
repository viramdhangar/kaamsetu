import type { AppLanguage } from './i18n';

export function shortDate(value: string, language: AppLanguage = 'hi') {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === 'en' ? 'en-IN' : 'hi-IN', { day: 'numeric', month: 'long' }).format(date);
}

export function dateAfter(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
}

export function distanceLabel(value: number | null, language: AppLanguage = 'hi') {
  if (value === null) return language !== 'en' ? 'दूरी उपलब्ध नहीं' : 'Distance unavailable';
  return `${value.toLocaleString(language === 'en' ? 'en-IN' : 'hi-IN', { maximumFractionDigits: 1 })} ${language !== 'en' ? 'किमी' : 'km'}`;
}
