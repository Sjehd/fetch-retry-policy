# fetch-retry-policy

A dependency-free wrapper around the standard Fetch API. It adds bounded retries, exponential full-jitter backoff, HTTP `Retry-After` support, and abort-aware waiting.

The default policy retries only `GET`, `HEAD`, and `OPTIONS`. This avoids accidentally repeating non-idempotent requests such as payments or form submissions.

## Requirements

- Node.js 20 or newer (uses the built-in Fetch API)
- No runtime dependencies

## Install

This package is prepared for npm publication but is **not published to the npm registry yet**.

Clone the repository for local use:

```sh
git clone https://github.com/Sjehd/fetch-retry-policy.git
cd fetch-retry-policy
npm test
```

To use it from another local project, install the cloned directory by path:

```sh
npm install ../fetch-retry-policy
```

## Usage

```js
import { retryFetch } from "fetch-retry-policy";

const response = await retryFetch("https://api.example.com/items", {}, {
  maxAttempts: 4,
  baseDelayMs: 200,
  maxDelayMs: 5_000,
});

if (!response.ok) {
  throw new Error(`Request failed: HTTP ${response.status}`);
}

const items = await response.json();
```

Pass ordinary Fetch options, including an `AbortSignal`:

```js
const controller = new AbortController();

const responsePromise = retryFetch("https://api.example.com/items", {
  signal: controller.signal,
});

controller.abort();
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `maxAttempts` | `3` | Total attempts, including the first request. |
| `baseDelayMs` | `250` | Initial exponential backoff ceiling. |
| `maxDelayMs` | `10000` | Maximum backoff ceiling. |
| `maxRetryAfterMs` | `30000` | Maximum delay accepted from `Retry-After`. |
| `retryStatuses` | `408, 425, 429, 500, 502, 503, 504` | Set of HTTP statuses eligible for retry. |
| `retryMethods` | `GET, HEAD, OPTIONS` | Set of methods eligible for retry. |
| `fetchImpl` | `globalThis.fetch` | Fetch-compatible implementation, useful for tests. |
| `sleep` | abort-aware timer | Injectable wait function. |
| `random` | `Math.random` | Injectable random source for deterministic tests. |
| `now` | `Date.now` | Injectable clock used for HTTP-date parsing. |

## Safety notes

- Non-safe methods are not retried unless explicitly added to `retryMethods`. Only opt in when the server operation is idempotent or protected by an idempotency key.
- If you opt in to retries for a request with a streaming body, ensure the body can be recreated for every attempt. Fetch request bodies are not generally replayable.
- A retry policy cannot determine whether a remote server completed an operation before a network failure.
- The wrapper returns the final `Response`; callers remain responsible for checking `response.ok` and consuming the body.
- `Retry-After` accepts integer delta-seconds or an HTTP date; fractional seconds are invalid. Accepted delays are capped to prevent unexpectedly long waits.
- This package does not add request timeouts. Use an `AbortSignal` when a deadline is required.

## Development

```sh
npm test
npm run check
```

Tests use Node's built-in test runner and do not make network requests.

## License

MIT. See [LICENSE](LICENSE).
