/** Only paths on this site, so a link cannot send someone elsewhere after login. */
export const safeNext = (value: unknown) =>
  typeof value === 'string' && /^\/(?![/\\])[\w\-./]*$/.test(value) ? value : '/app';
