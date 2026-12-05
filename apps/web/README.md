# @tg-search/web

Vue 3 + Vite Web UI for Telegram Search.

## Modes

- **Server mode** (`pnpm run web:dev`, `pnpm run web:build`): the UI talks to `apps/server` over `/ws` and fetches media from `/api/v1/*`.
- **Browser-only mode** (`pnpm dev`, `pnpm build`, `VITE_WITH_CORE=true`): the core runs in the browser on PGlite; there is no server.

## Routing to the server

The dev server (`vite.config.ts`) and the production nginx (`docker/nginx.conf`) forward the same routes to `BACKEND_URL`:

| Path | Forwarded as |
|---|---|
| `/ws` | unchanged, WebSocket |
| `/api/auth/*`, `/mcp`, `/v1/remote/*`, `/.well-known/oauth-*`, `/.well-known/openid-configuration*` | unchanged: OAuth issuer and MCP resource identifiers include these paths, and `tgs` calls `/v1/remote/*` with tokens for that resource |
| `/api/*` (everything else) | with the `/api` prefix removed |

The proxy must preserve the `Host` header for `/mcp`.

## Server sign-in (`TGS_AUTH=oauth`)

Logging in to Telegram at `/login` is the sign-in. On start the app reads `GET /api/auth/get-session`:

- `404`: the server runs without OAuth; nothing else happens.
- No session: once the Telegram account is ready (after `/login`, or right away with a saved session), the app sends `server:sign-in-ticket` over the WebSocket and exchanges the ticket at `POST /api/auth/sign-in/telegram-session` for a session cookie.

Pages under `src/pages/auth/` serve the authorization server's flow:

| Page | Purpose |
|---|---|
| `/auth/sign-in` | Where the server sends a client's authorization request. When Telegram is not logged in yet, it sends the user to `/login` with itself as `redirect`; once the account is ready the app returns here, and the page resumes the signed request from its own URL. Nothing about the request is stored in the browser. |
| `/auth/consent` | Shows the requesting client, scopes, and a chat scope selector (selected chats or all chats); Allow saves the per-authorization chat grant and completes consent, or Deny returns to the client. Active grants can be reviewed and revoked from `/settings`. |
| `/auth/device` | Approves a `tgs remote login` device code. |

The client for these endpoints is `src/lib/server-auth.ts`; the sign-in state and the ticket exchange live in `src/stores/server-auth.ts`, and the return from `/login` is in `src/App.vue`.

## UI & Design System

- **Tokens & themes**: `src/styles/tokens.css` defines the 4-layer neutral surface tokens (`--surface-canvas`, `--surface-panel`, `--surface-subtle`, `--surface-muted`, `--surface-elevated`), hairline borders, 4-step text ladder, and semantic statuses. `src/composables/use-theme.ts` manages light/dark/system mode and six curated accent themes (`mono` default, `blue`, `violet`, `emerald`, `amber`, `rose`), applied before first paint in `index.html`.
- **Context-aware shell**: `src/layouts/default.vue` pairs a 60px desktop `NavRail` with a framed workspace panel. The collapsible chat list pane renders only on `/chats` and `/chat/:id`, giving `/sync`, `/ai-chat`, and `/settings` the full workspace width.
- **Unified primitives**: shared controls live in `src/components/ui/` (`Button`, `ActionIcon`, `Input`, `Textarea`, `Segmented`, `Switch`, `Checkbox`, `Select`, `Tag`, `Badge`, `Progress`, `Empty`, `FormField`, `MessageComposer`, `BrandMark`, `Dialog`, `Popover`, `Tooltip`, `DropdownMenu`, `ContextMenu`). Preview all primitives at `/debug/ui`.
