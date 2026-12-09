# Security Policy

## Reporting a vulnerability

Please do not report security vulnerabilities in public issues. Use GitHub's private vulnerability reporting for this repository when available. Include the affected version, a clear impact description, and steps to reproduce. Do not include real secrets or private request data.

## Retry safety

The default policy retries only GET, HEAD, and OPTIONS. Do not enable retries for non-idempotent operations unless the server supports idempotency keys or an equivalent guarantee. Streaming request bodies may not be replayable. The library does not determine whether a remote operation completed before a network failure.
