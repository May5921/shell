# Security policy

Shell Lite is an experimental, single-user remote development interface. Pi tools execute with the Unix account's permissions; this is not a sandbox.

## Deploy safely

- Run as a dedicated, unprivileged account, never root.
- Keep the web gateway on loopback and the session daemon's Unix socket private.
- Use HTTPS with a trusted certificate, an independent high-entropy password, and rate limits at the reverse proxy.
- Do not grant access to untrusted users or share the password. Avoid storing secrets in browsable project directories.
- Back up the private state directory and update Node.js, Pi and dependencies.
- The project root constrains the file browser, not commands executed by Pi.

## Reporting

Do not post credentials, transcripts, private paths or a working exploit in a public issue. If GitHub private vulnerability reporting is available, use the Security tab to send a report. Otherwise open an issue requesting a private contact method, without sensitive details.

This preview has automated tests, but has not undergone an independent security audit.