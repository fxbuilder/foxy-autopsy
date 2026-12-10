export const liveAgreementVersion = '2026-12-09.1';
export const liveAgreementCookie = 'foxy_live_agreement';
export const liveAgreementLifetimeSeconds = 8 * 60 * 60;

export function liveAgreementCookieValue(cookies: string | undefined | null) {
  const prefix = liveAgreementCookie + '=';
  const matches = cookies?.split(';').map(cookie => cookie.trim()).filter(cookie => cookie.startsWith(prefix));
  if (matches?.length !== 1) return;
  const value = matches[0].slice(prefix.length);
  return /^v1\.\d{10}\.[a-f0-9]{64}$/.test(value) ? value : undefined;
}
