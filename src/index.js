const DEFAULT_RETRY_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const DEFAULT_RETRY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const HTTP_DATE_PATTERN = /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{2} \d{2}:\d{2}:\d{2} GMT|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?: [1-9]|[12]\d|3[01]) \d{2}:\d{2}:\d{2} \d{4})$/;

function abortError(signal) {
  return signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function abortableSleep(milliseconds, signal) {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  if (milliseconds <= 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(abortError(signal));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
}

function jitterDelay(random, ceiling) {
  const sample = random();
  if (!Number.isFinite(sample)) {
    throw new TypeError("random must return a finite number.");
  }
  return Math.floor(Math.min(1, Math.max(0, sample)) * ceiling);
}

/**
 * Parse the HTTP Retry-After header as delta-seconds or an HTTP date.
 * Delta-seconds follow the HTTP grammar and therefore contain whole digits only.
 * Returns null when the value is absent or invalid.
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== "string" || value.trim() === "") return null;

  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return null;
    const milliseconds = seconds * 1000;
    return Number.isFinite(milliseconds) ? milliseconds : Number.MAX_SAFE_INTEGER;
  }

  if (!HTTP_DATE_PATTERN.test(trimmed)) return null;
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) return null;
  return Math.max(0, timestamp - now);
}

function validateOptions({ maxAttempts, baseDelayMs, maxDelayMs, maxRetryAfterMs, random, now }) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new TypeError("maxAttempts must be an integer greater than or equal to 1.");
  }
  for (const [name, value] of Object.entries({ baseDelayMs, maxDelayMs, maxRetryAfterMs })) {
    if (!Number.isFinite(value) || value < 0) {
      throw new TypeError(`${name} must be a finite non-negative number.`);
    }
  }
  if (typeof random !== "function") throw new TypeError("random must be a function.");
  if (typeof now !== "function") throw new TypeError("now must be a function.");
}

function getHeader(response, name) {
  try {
    return response.headers?.get?.(name) ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch with bounded retries for safe methods.
 *
 * @param {RequestInfo | URL} input
 * @param {RequestInit} [init]
 * @param {object} [options]
 * @returns {Promise<Response>}
 */
export async function retryFetch(input, init = {}, options = {}) {
  const {
    maxAttempts = 3,
    baseDelayMs = 250,
    maxDelayMs = 10_000,
    maxRetryAfterMs = 30_000,
    retryStatuses = DEFAULT_RETRY_STATUSES,
    retryMethods = DEFAULT_RETRY_METHODS,
    fetchImpl = globalThis.fetch,
    sleep = abortableSleep,
    random = Math.random,
    now = Date.now,
  } = options;

  validateOptions({ maxAttempts, baseDelayMs, maxDelayMs, maxRetryAfterMs, random, now });
  if (typeof fetchImpl !== "function") throw new TypeError("A Fetch-compatible fetchImpl function is required.");
  if (typeof sleep !== "function") throw new TypeError("sleep must be a function.");
  if (!retryStatuses || typeof retryStatuses.has !== "function") {
    throw new TypeError("retryStatuses must be a Set-like object with a has() method.");
  }
  if (!retryMethods || typeof retryMethods.has !== "function") {
    throw new TypeError("retryMethods must be a Set-like object with a has() method.");
  }

  const method = String(init.method ?? input?.method ?? "GET").toUpperCase();
  const canRetry = retryMethods.has(method);
  const signal = init.signal ?? input?.signal;

  for (let attempt = 1; ; attempt += 1) {
    let response;

    try {
      response = await fetchImpl(input, init);
    } catch (error) {
      if (!canRetry || attempt >= maxAttempts || signal?.aborted) throw error;
      const ceiling = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
      await sleep(jitterDelay(random, ceiling), signal);
      continue;
    }

    if (!canRetry || attempt >= maxAttempts || !retryStatuses.has(response.status)) {
      return response;
    }

    const retryAfter = parseRetryAfter(getHeader(response, "retry-after"), now());
    const ceiling = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
    const backoff = jitterDelay(random, ceiling);
    const delay = retryAfter === null ? backoff : Math.min(maxRetryAfterMs, retryAfter);

    try {
      await response.body?.cancel?.();
    } catch {
      // A failed body cancellation must not hide the response retry decision.
    }

    await sleep(delay, signal);
  }
}

export { DEFAULT_RETRY_METHODS, DEFAULT_RETRY_STATUSES };
