# BotCord

BotCord is a Windows desktop workspace for Discord bot operators. Browse the channels your bot can access, send and receive messages, moderate servers, build Components V2 messages, and inspect Discord REST and Gateway activity. The synthetic **Demo workspace** opens by default and needs no Discord account.

## Install on Windows

1. Open [BotCord Releases](https://github.com/pamife/BotCord/releases) and choose the latest `BotCord_<version>_x64-setup.exe`.
2. Run setup with your regular Windows account. The default installation is per user. Setup installs WebView2 when needed, which requires an internet connection.
3. Launch BotCord from Start. The setup wizard also offers a desktop shortcut.

The MSI is available for managed installation and may require administrator approval. To run the installer-free build, extract both files from the portable ZIP to the same folder and launch `BotCord.exe`. The portable build requires WebView2 and uses the current Windows profile for settings and credentials. Replace the extracted files to upgrade it.

Windows may show a SmartScreen warning for builds without an Authenticode certificate. Verify the SHA-256 hash in `checksums.sha256`. BotCord’s signed-update verification is independent of Windows Authenticode.

Installed release builds check the public GitHub update feed at startup. When an update is offered, choose **Install update** to verify its signature and apply it. You can turn off startup checks in **Settings → About**. Upgrading preserves your settings and saved accounts. You can remove accounts in **Settings → Bot accounts** and uninstall using Windows **Installed apps**.

## Connect a bot

1. Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications) and install it in a test server with the permissions it needs.
2. Select **Add bot account** in BotCord. Paste the token into the masked password field in the Windows credential prompt.
3. To read full guild message content, enable **Message Content Intent** in the Developer Portal where eligible. In BotCord’s account manager, enable **Request Message Content Intent** for that bot, then connect.

Each connection uses part of that bot’s Discord Gateway session quota. BotCord can run alongside your bot and leaves interaction handling to it. Connecting multiple accounts keeps their sessions separate. Disconnect unused Gateway sessions from the account manager.

Press **Ctrl K** to find channels and tools. Use **Shift Enter** for a new line in chat.

## Windows development

Install Node.js 24, Rust stable with Rustfmt and Clippy, and Microsoft C++ Build Tools with **Desktop development with C++**. WebView2 is usually present on Windows 11. MSI builds require the Windows VBScript feature.

```powershell
npm ci
npm run dev:desktop
```

Use `npm run dev` for the browser-based demo.

```powershell
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run lint
npm run typecheck
npm run test
npm run tauri build -- --ci --target x86_64-pc-windows-msvc --bundles nsis,msi -- --locked
```

Windows build output is under `src-tauri/target/x86_64-pc-windows-msvc/release/bundle`. To stage an unsigned local build, run `node scripts/windows-release.mjs stage-local`. Use the release instructions for signing and publication.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The app starts in Demo mode | Open the bot account switcher and select a saved account. |
| Discord reports an invalid credential | Regenerate the bot token in the Developer Portal and add the bot again. |
| Guild messages have missing content | Verify the Message Content Intent in the Developer Portal and reconnect with the intent enabled in BotCord. |
| Member listing fails | Check the bot’s access and privileged **Server Members Intent**. Member lookup by ID is also available in server administration. |
| Gateway refuses to reconnect | Review account diagnostics for disallowed intents or exhausted session starts. |
| A moderation action is unavailable | Check both effective permissions and the bot’s highest role. |
| A DM cannot be opened | Discord may block the bot from contacting that user. The inbox indexes DMs seen or opened by BotCord. |
| Installer cannot finish WebView2 setup | Check internet access and Windows policy for installing the WebView2 Runtime. |

See the [implementation status](IMPLEMENTATION.md), [security model](SECURITY.md), [release process](RELEASING.md), and [changelog](CHANGELOG.md).
