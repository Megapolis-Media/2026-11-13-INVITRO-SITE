// Only the documented FaceCast player endpoint can become an embedded frame.
export function facecastPlayerUrl(value: string) {
  const url = URL.parse(value);
  if (!url || url.origin !== 'https://facecast.net' || url.username || url.password ||
    !/^\/w\/[a-z\d_-]+\/?$/i.test(url.pathname)) {
    return null;
  }
  return url.href;
}
