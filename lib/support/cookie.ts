export const guestCookieName = '__Host-invitro-support-guest';
export const supportCookieName = '__Host-invitro-support';
export const supportCookieAttributes = 'Path=/; Secure; HttpOnly; SameSite=Lax';
export const expiredSupportCookie = `${supportCookieName}=; Max-Age=0; ${supportCookieAttributes}`;
