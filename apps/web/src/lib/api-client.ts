"use client";

/**
 * Client-side API helper. Sends requests to our own Route Handlers.
 * Clerk's middleware automatically attaches the session cookie.
 */
export async function apiFetch<T>(
  path: string,
  options?: RequestInit
): Promise<{ data?: T; error?: { code: string; message: string } }> {
  const res = await fetch(`/api/v1${path}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });

  let json: Record<string, unknown>;
  try {
    json = await res.json();
  } catch {
    return {
      error: {
        code: "PARSE_ERROR",
        message: `Server returned non-JSON response (${res.status})`,
      },
    };
  }

  if (!res.ok) {
    const err = json.error as { code: string; message: string } | undefined;
    return { error: err ?? { code: "UNKNOWN", message: res.statusText } };
  }

  return { data: json.data as T };
}
