/** A stored calendar date (YYYY-MM-DD) as people read it, e.g. "31 Dec 2026". No time zone applies to it. */
export function dayFormat(locale: string) {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return (day: string) => format.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
}
