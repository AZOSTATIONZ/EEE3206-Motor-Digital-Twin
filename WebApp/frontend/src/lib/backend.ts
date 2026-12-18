/** Backend location as seen from the browser. */
export function backendBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_MDT_BACKEND_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window === "undefined") return "http://localhost:4000";
  return `${window.location.protocol}//${window.location.hostname}:4000`;
}

export function websocketUrl(base = backendBaseUrl()): string {
  return `${base.replace(/^http/, "ws")}/ws`;
}
