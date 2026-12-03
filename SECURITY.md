# Security

Report vulnerabilities privately through GitHub if private vulnerability reporting is enabled, or contact the repository owner privately. Redact tokens, message bodies, and private guild data from reports.

## Credentials and network

A masked native Windows credential dialog collects bot tokens. Rust verifies the bot identity and saves the token in Windows Credential Manager. SQLite stores account metadata and a bounded DM channel index. The frontend stores workspace preferences and drafts. Chat history stays in memory. An incoming webhook URL is entered through the native prompt and used once.

Discord API routes are allowlisted in Rust and use Discord API v10. BotCord lets Discord enforce server membership and channel access. Administration also checks effective permissions and role hierarchy before performing supported mutations. Outbound mentions are disabled by default. The chat composer can grant per-message mass mentions after explicit confirmation.

## Rendering and diagnostics

The renderer treats Discord markdown and message data as untrusted. It skips raw HTML, loads inline media from permitted Discord CDN origins, and opens HTTPS links through the system browser after user interaction. A restrictive Tauri CSP and minimal window capabilities limit the webview. Inspectors show bounded metadata without credentials, private message bodies, session IDs, or webhook URLs.

## Distribution

Release builds verify updater signatures using a public key embedded at build time. The private key belongs in GitHub Actions Secrets. The Windows installers and portable ZIP contain the application and runtime bootstrapper or launcher assets only. Installer builds without Authenticode can trigger SmartScreen. See [release configuration](RELEASING.md).
