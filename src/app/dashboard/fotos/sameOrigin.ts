// Next may expose the internal listener in request.url. Compare the browser origin
// with the Host received by this dashboard, including the port on local servers.
export function isDashboardOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!origin || (site && site !== "same-origin")) return false;
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.origin === origin &&
      url.host === request.headers.get("host")
    );
  } catch {
    return false;
  }
}
