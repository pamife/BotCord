# BotCord

A Windows desktop workspace for Discord bot operators. BotCord uses the official Discord Bot API through its Rust backend. Demo mode is available without a bot account.

## Development

On Windows, install Node.js 22.12 or later, Rust stable, and the Microsoft C++ Build Tools with **Desktop development with C++**. Windows 11 normally includes WebView2.

```powershell
npm ci
npm run dev:desktop
```

Use `npm run dev` for the browser-based demo. Run `npm run lint`, `npm run test`, and `npm run build` for frontend verification.

See [implementation status](IMPLEMENTATION.md), [security](SECURITY.md), and [release history](CHANGELOG.md).
