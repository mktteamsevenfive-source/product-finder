export interface CurrentUser {
  name: string;
  email: string;
}

let currentUserRequest: Promise<CurrentUser | null> | null = null;

const AUTH_RETRY_DELAY_MS = 150;

function waitForAuthRetry() {
  return new Promise((resolve) => setTimeout(resolve, AUTH_RETRY_DELAY_MS));
}

async function requestCurrentUser() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch("/api/auth/me", {
      cache: "no-store",
      credentials: "same-origin",
    });

    if (response.ok) {
      return response.json() as Promise<CurrentUser>;
    }

    if (response.status !== 401 || attempt === 1) return null;
    await waitForAuthRetry();
  }

  return null;
}

export function clearCurrentUserCache() {
  currentUserRequest = null;
}

export function getCurrentUser(forceRefresh = false) {
  if (forceRefresh) clearCurrentUserCache();

  currentUserRequest ??= requestCurrentUser()
    .catch(() => null)
    .then((user) => {
      if (!user) clearCurrentUserCache();
      return user;
    });

  return currentUserRequest;
}

export async function fetchWithAuthRetry(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, init);
  if (response.status !== 401) return response;

  const user = await getCurrentUser(true);
  if (!user) return response;

  return fetch(input, init);
}
