import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  clearCurrentUserCache,
  fetchWithAuthRetry,
  getCurrentUser,
} from "./client-auth";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearCurrentUserCache();
});

test("getCurrentUser retries one transient 401", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return calls === 1
      ? new Response(null, { status: 401 })
      : Response.json({ name: "Mari", email: "mari@example.com" });
  };

  const user = await getCurrentUser();

  assert.equal(calls, 2);
  assert.equal(user?.email, "mari@example.com");
});

test("getCurrentUser does not cache a failed auth check", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return calls <= 2
      ? new Response(null, { status: 401 })
      : Response.json({ name: "Mari", email: "mari@example.com" });
  };

  assert.equal(await getCurrentUser(), null);
  assert.equal((await getCurrentUser())?.email, "mari@example.com");
  assert.equal(calls, 3);
});

test("fetchWithAuthRetry retries an authorized request after auth recovers", async () => {
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url === "/api/search" && urls.filter((item) => item === url).length === 1) {
      return new Response(null, { status: 401 });
    }
    if (url === "/api/auth/me") {
      return Response.json({ name: "Mari", email: "mari@example.com" });
    }
    return Response.json({ count: 1 });
  };

  const response = await fetchWithAuthRetry("/api/search");

  assert.equal(response.status, 200);
  assert.deepEqual(urls, ["/api/search", "/api/auth/me", "/api/search"]);
});
