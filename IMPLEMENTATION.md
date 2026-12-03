# Implementation

BotCord uses React, TypeScript, Zustand, Tailwind, Radix UI primitives, and Tauri 2. Rust handles Discord API v10 requests, the Twilight Gateway, permission checks, credential storage, upload validation, SQLite, and signed updates. Browser mode uses synthetic data. Snowflakes are strings across the webview boundary.

| Milestone | Implementation |
| --- | --- |
| Desktop shell | Custom window controls, discoverable bot and server navigation, collapsible categories, adjustable panels, command palette, toasts, themes, accents, and chat density |
| Authentication and Gateway | Native masked credential input, saved bot accounts, Credential Manager, independent bot sessions, Twilight heartbeats and resume, intent preference and diagnostics |
| Server and channel navigation | Guild details, channel categories and types, active and accessible archived threads, permission-filtered access, favorites, and account-scoped read state |
| Chat and DMs | Pagination, virtualized history, live updates, formatted replies, reactions, drafts, uploads, Discord Markdown, and a bounded bot DM index |
| Member roster and emoji | Hoisted-role grouping, server identities, Gateway presence and membership updates, Unicode and guild emoji search, and shared composer, reaction, and Studio pickers |
| Server administration | Member lookup, search and pagination, nicknames, moderation, roles, channels and categories, overwrites, bans, audit logs, webhooks, and selected guild settings |
| Components Studio | Editable nested trees, sibling drag reordering, visual properties, JSON, validation, preview, templates, attachment selection, embed mode, and bot or webhook delivery |
| Developer tools | Bounded Gateway and REST diagnostics, documented endpoint presets, command management, permission calculator, and snowflake decoding |
| Distribution | Per-user NSIS and optional MSI with a WebView2 bootstrapper, an installer-free ZIP, SHA-256 staging, signed updater integration, and tag-driven GitHub Actions packaging |

## Architecture

- `src-tauri/src/credentials.rs`, `database.rs`, and `sessions.rs` own secrets, metadata, and account-scoped connections.
- `gateway.rs`, `rest.rs`, and `diagnostics.rs` keep session events and rate-limit state separate from the renderer. The latter exposes metadata only.
- `guilds.rs`, `permissions.rs`, `messages.rs`, `components.rs`, `admin.rs`, and `developer.rs` validate the app’s supported Discord operations before sending them.
- `src/useWorkspace.ts` coordinates transient workspace data. Zustand persists presentation preferences and drafts only. Message, member, event, and DM indexes are bounded.
- `src/discordMarkdown.ts` adds Discord-specific tokens and rules around the Markdown parser. Chat, embeds, Components V2, and replies share the safe renderer.
- `src-tauri/src/emojis.rs` filters guild emoji through documented bot endpoints. The webview caches available catalogs per account and guild, refreshes them on Gateway events, and loads bundled Unicode data on demand.
- `src-tauri/src/updates.rs` and `scripts/windows-release.mjs` handle signed update installation and publishable release assets.

## Verification and follow-up

Windows verification covered per-user NSIS install, both shortcuts, WebView2 startup, demo chat, and uninstall. The portable ZIP launched successfully and the MSI extracted with the expected version metadata. SHA-256 checks matched all three packages. Edge smoke testing covered the palette, Studio sending, snowflakes, themes, and a narrow viewport.

The local suite has 13 Rust tests and 18 frontend tests. Discord regressions cover role ordering, hoisted grouping, member and presence dispatches, safe Markdown and Components V2, Unicode skin tones and aliases, and static and animated custom emojis. GitHub Actions also checks native startup.

The 0.1.1 release workflow uses the production updater key and installs the previous NSIS version on a disposable Windows runner. The upgrade smoke checks appearance preferences, account metadata, and a synthetic Windows credential before release publication. The 0.1.0 local installers use an unsigned configuration, so those users install 0.1.1 manually once to enable signed updates.

Real Discord behavior still needs end-to-end testing with a dedicated staging bot. Member browsing, archived threads, and message history are bounded. Native system notifications, multi-shard Gateway operation, additional language support, and advanced editor and reconnection coverage are tracked separately.

- [Live Discord staging verification](https://github.com/pamife/BotCord/issues/3)
- [Large-server navigation and cache options](https://github.com/pamife/BotCord/issues/2)
- [Visual editor, Gateway integration, and upgrade coverage](https://github.com/pamife/BotCord/issues/1)
- [Production release signing and publication](https://github.com/pamife/BotCord/issues/4)
