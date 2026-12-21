// The only layer that talks to the engine: the app's own plugin routes (/v1/apps/<id>/...). Adapted from
// MolfarWav/Molfar.Vertep-Social d319e90, src/lib/api.ts. `?mock=1` (or `?mock=words`) runs the same plugin routes
// in the page over files in memory (a design preview and browser checks without an engine; `words` answers the
// model calls with canned text, `1` lets every model call fail so the plain words show).
export const MOCK: string | null = (() => {
  try {
    return new URLSearchParams(location.search).get("mock");
  } catch {
    return null;
  }
})();

// the frame URL is /app/<user>/<app>/ (the app's id is the third segment)
const APP_ID = (() => {
  try {
    return decodeURIComponent(location.pathname.split("/").filter(Boolean)[2] ?? "freemarch");
  } catch {
    return "freemarch";
  }
})();
export const API = `/v1/apps/${APP_ID}`;

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** One call to a plugin route. A non-2xx answer throws an ApiError carrying the route's `error` text. */
export async function call<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (MOCK) {
    const { mockCall } = await import("@/lib/mock-host");
    return mockCall<T>(method, path, body, MOCK === "words");
  }
  const res = await fetch(API + path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new ApiError(json?.error ?? `the engine answered ${res.status}`, res.status);
  return json as T;
}
