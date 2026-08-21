/**
 * Behind Railway's proxy `request.url` is the container's own address, so anything derived
 * from it redirects the browser to `https://0.0.0.0:8080/…` and drops cookie Secure flags.
 * The public origin has to come from the forwarded headers.
 *
 * This also has to match the redirect URI registered with Google exactly, so it is the one
 * place that decides what "this site's address" means.
 */
export function publicOrigin(headerList: Headers, requestUrl: string): string {
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  if (!host) return new URL(requestUrl).origin;

  const proto =
    headerList.get("x-forwarded-proto")?.split(",")[0].trim() ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  return `${proto}://${host}`;
}
