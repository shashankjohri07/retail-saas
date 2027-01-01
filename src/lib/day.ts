/** A stored calendar date (YYYY-MM-DD) as people read it, e.g. "31 Dec 2026". No time zone applies to it. */
export function dayFormat(locale: string) {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return (day: string) => format.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
}

/** The calendar date (YYYY-MM-DD) in a business's time zone. The server's own clock is UTC. */
export const dayIn = (timeZone: string, at = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/** The financial year so far, which starts on 1 April. */
export function financialYear(timeZone: string) {
  const to = dayIn(timeZone);
  const year = Number(to.slice(0, 4)) - (Number(to.slice(5, 7)) < 4 ? 1 : 0);
  return { from: `${year}-04-01`, to };
}
