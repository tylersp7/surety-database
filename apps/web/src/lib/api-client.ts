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

  const json = await res.json();

  if (!res.ok) {
    return { error: json.error ?? { code: "UNKNOWN", message: res.statusText } };
  }

  return { data: json.data };
}
