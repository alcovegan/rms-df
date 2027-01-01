export const SESSION_COOKIE = 'rms_session';
export const SESSION_DAYS = 30;
const SECONDS_IN_DAY = 86_400;

/** What the browser has sent as the cookie of the session, right or wrong. Undefined if there is none. */
export function readSessionCookie(header: string | undefined): string | undefined {
  for (const pair of header?.split(';') ?? []) {
    const [name = '', ...value] = pair.split('=');
    if (name.trim() === SESSION_COOKIE) return value.join('=').trim() || undefined;
  }
  return undefined;
}

interface CookieOptions {
  /** The installation is reached over HTTPS: then the browser sends the cookie over nothing else. */
  readonly isSecure: boolean;
}

/** No script can read it, and no page of another site can send it along with something that changes data. */
function writeCookie(value: string, maxAge: number, { isSecure }: CookieOptions): string {
  return [`${SESSION_COOKIE}=${value}`, `Max-Age=${maxAge}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', ...(isSecure ? ['Secure'] : [])].join('; ');
}

export function sessionCookie(token: string, options: CookieOptions): string {
  return writeCookie(token, SESSION_DAYS * SECONDS_IN_DAY, options);
}

/** Makes the browser forget it. */
export function endedSessionCookie(options: CookieOptions): string {
  return writeCookie('', 0, options);
}
