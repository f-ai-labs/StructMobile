# Struct Mobile

A phone-sized agent built with **React + Vite + TypeScript** and **Tauri 2**. It is the mobile companion to the [Struct desktop app](https://github.com/f-ai-labs/Struct) and shares its account, settings and chat database through Supabase.

Repo: <https://github.com/f-ai-labs/StructMobile>

## Highlights

- **Chat agent with native tool calling** against any OpenAI-compatible provider (OpenAI, Groq, OpenRouter, Gemini, NVIDIA, Ollama, llama.cpp, FreeLLMAPI or a custom endpoint).
- **Phone-first tools** instead of file and shell tools:
  - clipboard read/write
  - local notifications
  - native share sheet
  - open links, mail, dialer and SMS
  - foreground location
  - haptics
  - notes and reminders
  - camera-roll style file attachments (images inline, PDFs and text extracted, a video frame for videos)
- **Approvals before sensitive actions**, with per-category permissions (device, communication, network, app, swarms).
- **Named agent swarms**: the model defines specialized sub-agents, they run in parallel, and their reports are merged back.
- **Memory**: facts saved by the agent are injected into later conversations.
- **OAuth connectors**: register your own OAuth app, paste its client id, and connect any service with PKCE. The agent can then call that API through `connector_request`.
- **Shared account**: same Supabase project as desktop for `user_settings`, `chats`, encrypted provider keys and the profile.
- **Mobile UI from the desktop app**: the real Struct prompt bar/composer, thinking indicator, markdown renderer, account panel and chat history sidebar.

## Pairing with the desktop app

Like OpenCode's phone app: pair once, and the desktop's agent, chats and
projects are driven from the phone — in the **same UI** as before (pairing is
a layer in `src/App.tsx`, not a replacement screen).

1. On the **desktop**, open Settings → **Phone pairing**: it shows the LAN
   address, port `47631`, and a 6-digit code that expires after 5 minutes
   (plus "New code" / "Revoke all phones").
2. On the phone, open Settings → **Desktop pairing** → **Pair desktop**, and
   enter that address + code. The code is one-time; the phone stores a token
   and reconnects on launch. Unpair from the same settings section.
3. While paired, the history drawer lists the desktop's chats — each tagged
   with its project folder — sends run the desktop agent in that project
   (its files/tools/approvals, live-updated over SSE), and tool approvals
   pop up in the usual approval sheet. Unpaired, the app behaves exactly as
   before (on-device agent + Supabase sync). Same Wi-Fi only; no relay yet.

Desktop side: `electron/remoteServer.cjs` in the Struct repo
(`POST /pair/claim`, `GET /api/sessions`, `POST /api/messages`,
`POST /api/approvals`, `GET /api/events` SSE, Bearer-token auth; tokens are
stored hashed in `<userData>/remote/remote-tokens.json`).
Phone side: `src/lib/desktopClient.ts` + `src/components/PairScreen.tsx`,
wired into `src/App.tsx`.

## Run it

```bash
npm install
npm run dev          # web preview (http://localhost:5173)
npm run tauri dev    # native window (needs the Tauri system deps)
```

To open the dev server from a phone on the same Wi-Fi, `vite.config.ts` binds to the LAN (`server.host`). Use `http://<your-computer-ip>:5173` on the phone.

### Configuration

1. Open **Settings → AI Providers** and choose a provider (or Custom).
2. Set the base URL, model and API key. For a local server, turn off **Requires API key**.
3. From a phone, `localhost` is the phone: use your computer’s LAN address for Ollama/llama.cpp (e.g. `http://192.168.1.20:11434/v1`).

Account features use `.env`:

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

## Build for phones

Tauri 2 builds the same shell for Android and iOS:

```bash
npm run tauri android init
npm run tauri android dev
npm run tauri android build

npm run tauri ios init     # macOS + Xcode only
npm run tauri ios dev
```

Prerequisites:

- **Android**: Android Studio, Android SDK/NDK, Java 17+, Rust Android targets.
- **iOS**: macOS, Xcode and the Rust iOS targets.
- Microphone dictation on iOS needs `NSMicrophoneUsageDescription` (`src-tauri/Info.ios.plist`); Android needs `RECORD_AUDIO` in the generated `AndroidManifest.xml`.

The bundle identifier is `com.lumorixstudios.structmobile`.

## Architecture

```
src/
  App.tsx                 chat UI, sessions, approvals, settings wiring
  agent.ts                agent loop (stream → tools → repeat, repeat guards)
  providers.ts            OpenAI-compatible streaming + tool schemas
  swarm.ts                named parallel sub-agents
  connectors.ts           generic OAuth 2.0 PKCE connectors
  memory.ts               remembered facts + prompt injection
  reminders.ts            local reminders → notifications
  artifacts.ts            .ics invites, Markdown/HTML documents
  mobileSettings.ts       appearance/permission settings + application
  tokenUsage.ts           token accounting for the dashboard
  store.ts                settings/sessions persisted through Rust
  tools/
    registry.ts           tool catalogue + execution
    native.ts             Tauri plugin wrappers with web fallbacks
  components/             Settings, Account, History, Markdown, AIComposer, …
src-tauri/
  src/lib.rs              Rust state store, device info, Tauri plugins
```

Rust owns durable state: `load_state` / `save_state` / `delete_state` write JSON files in the app data directory, and the webview keeps a synchronous `localStorage` cache.

## Privacy

- API keys are stored on-device unless you sign in, in which case they can live encrypted in your account.
- Conversations and notes stay local until you sign in; then settings and chats sync to your account.
- No analytics or telemetry.

## Status

Early MVP, developed alongside the desktop app. Connectors for Gmail, Spotify, Google Calendar, Notion, Slack and similar services need OAuth apps/backends; the generic connector framework is already here.
