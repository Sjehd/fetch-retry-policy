import test from "node:test";
import assert from "node:assert/strict";
import { parseRetryAfter, retryFetch } from "../src/index.js";

function response(status, headers = {}, onCancel = () => {}) {
  return {
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    body: { cancel: async () => onCancel() },
  };
}

function testOptions(overrides = {}) {
  const delays = [];
  return {
    delays,
    options: {
      fetchImpl: async () => response(200),
      sleep: async (ms) => { delays.push(ms); },
      random: () => 0.5,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      ...overrides,
    },
  };
}

test("parses Retry-After integer delta seconds and HTTP dates", () => {
  assert.equal(parseRetryAfter("2"), 2_000);
  assert.equal(parseRetryAfter("0"), 0);
  assert.equal(parseRetryAfter("0.25"), null);
  assert.equal(parseRetryAfter("1.5"), null);
  assert.equal(parseRetryAfter("Wed, 21 Oct 2015 07:28:00 GMT", Date.parse("Wed, 21 Oct 2015 07:27:58 GMT")), 2_000);
  assert.equal(parseRetryAfter("Sunday, 06-Nov-94 08:49:37 GMT", Date.parse("Sun, 06 Nov 1994 08:49:36 GMT")), 1_000);
  assert.equal(parseRetryAfter("Sun Nov  6 08:49:37 1994", Date.parse("Sun, 06 Nov 1994 08:49:36 GMT")), 1_000);
  assert.equal(parseRetryAfter("Wed, 21 Oct 2015 07:27:00 GMT", Date.parse("Wed, 21 Oct 2015 07:28:00 GMT")), 0);
  assert.equal(parseRetryAfter("invalid"), null);
  assert.equal(parseRetryAfter(null), null);
});

test("retries a safe GET after a retryable response", async () => {
  let calls = 0;
  const { delays, options } = testOptions({
    fetchImpl: async () => (++calls === 1 ? response(503) : response(200)),
  });

  const result = await retryFetch("https://example.test", {}, options);
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(delays, [50]);
});

test("does not retry POST by default", async () => {
  let calls = 0;
  const { delays, options } = testOptions({
    fetchImpl: async () => { calls += 1; return response(503); },
  });

  const result = await retryFetch("https://example.test", { method: "POST" }, options);
  assert.equal(result.status, 503);
  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
});

test("honors Retry-After and caps the requested delay", async () => {
  let calls = 0;
  const { delays, options } = testOptions({
    maxRetryAfterMs: 1_500,
    fetchImpl: async () => (++calls === 1 ? response(429, { "retry-after": "5" }) : response(200)),
  });

  await retryFetch("https://example.test", {}, options);
  assert.deepEqual(delays, [1_500]);
});

test("uses exponential full-jitter backoff when Retry-After is absent or invalid", async () => {
  let calls = 0;
  const { delays, options } = testOptions({
    random: () => 1,
    fetchImpl: async () => (++calls === 1
      ? response(503, { "retry-after": "1.5" })
      : calls === 2 ? response(503) : response(200)),
  });

  await retryFetch("https://example.test", {}, options);
  assert.deepEqual(delays, [100, 200]);
});

test("uses exponential full-jitter backoff when Retry-After is absent", async () => {
  let calls = 0;
  const { delays, options } = testOptions({
    random: () => 1,
    fetchImpl: async () => (++calls < 3 ? response(503) : response(200)),
  });

  await retryFetch("https://example.test", {}, options);
  assert.deepEqual(delays, [100, 200]);
});

test("retries a network error for a safe method", async () => {
  let calls = 0;
  const { options } = testOptions({
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("network unavailable");
      return response(200);
    },
  });

  const result = await retryFetch("https://example.test", {}, options);
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
});

test("returns the last retryable response when attempts are exhausted", async () => {
  let calls = 0;
  const { options } = testOptions({
    maxAttempts: 2,
    fetchImpl: async () => { calls += 1; return response(503); },
  });

  const result = await retryFetch("https://example.test", {}, options);
  assert.equal(result.status, 503);
  assert.equal(calls, 2);
});

test("validates retry configuration and random samples", async () => {
  await assert.rejects(
    retryFetch("https://example.test", {}, { fetchImpl: async () => response(200), maxAttempts: 0 }),
    /maxAttempts/,
  );
  await assert.rejects(
    retryFetch("https://example.test", {}, { fetchImpl: async () => response(200), now: 1 }),
    /now/,
  );
  await assert.rejects(
    retryFetch("https://example.test", {}, {
      fetchImpl: async () => response(503),
      sleep: async () => {},
      random: () => Number.NaN,
    }),
    /random must return a finite number/,
  );
});

test("aborts the real retry wait when the request signal is aborted", async () => {
  const controller = new AbortController();
  const options = {
    baseDelayMs: 1_000,
    random: () => 1,
    fetchImpl: async () => response(503),
  };
  const promise = retryFetch("https://example.test", { signal: controller.signal }, options);
  setTimeout(() => controller.abort(new Error("cancelled by test")), 10);
  await assert.rejects(promise, /cancelled by test/);
});

test("cancels a retry response body before waiting", async () => {
  let cancellations = 0;
  let calls = 0;
  const { options } = testOptions({
    fetchImpl: async () => (++calls === 1
      ? response(503, {}, () => { cancellations += 1; })
      : response(200)),
  });

  await retryFetch("https://example.test", {}, options);
  assert.equal(cancellations, 1);
  assert.equal(calls, 2);
});

test("allows explicit opt-in for an idempotent custom method", async () => {
  let calls = 0;
  const { options } = testOptions({
    retryMethods: new Set(["REPORT"]),
    fetchImpl: async () => (++calls === 1 ? response(503) : response(200)),
  });

  const result = await retryFetch("https://example.test", { method: "REPORT" }, options);
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
});
