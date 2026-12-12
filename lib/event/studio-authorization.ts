export function studioAuthorization(secret: string, username = '') {
  const credentials = new TextEncoder().encode(`${username}:${secret}`);
  return `Basic ${btoa(String.fromCharCode(...credentials))}`;
}
