# Changelog

## 1.1.1

- Parse Retry-After delta-seconds according to HTTP syntax (whole digits only).
- Validate HTTP-date formats before parsing to avoid treating arbitrary strings as dates.
- Fall back to bounded jitter when a Retry-After value is invalid.
- Validate the injected clock and random samples.
- Add regression coverage for aborting retry waits and cancelling discarded response bodies.

## 1.1.0

- Added complete npm package metadata and an explicit published-file allowlist.
- Added a prepublish check so tests and syntax validation run before publishing.
- Expanded CI to test supported Node.js versions across Linux, Windows, and macOS.
- Added a package-content check that does not publish to the registry.

## 1.0.0

- Initial release of a dependency-free Fetch retry wrapper.
- Added safe-method defaults, bounded exponential backoff, Retry-After parsing, and abort-aware sleep.
- Added deterministic unit tests and Node.js 20/22/24 CI coverage.
