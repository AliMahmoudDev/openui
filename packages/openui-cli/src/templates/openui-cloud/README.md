This is an [OpenUI](https://openui.com) Cloud project bootstrapped with [`openui-cli`](https://openui.com/docs/agent/getting-started/quickstart).

## Setup

The CLI creates `.env`. If you copied this template manually, create `.env.local`
with the values below.

```bash
THESYS_API_KEY=sk-th-your-key
OPENUI_MODEL=google/gemini-3.1-pro-free
DEMO_USER_ID=demo-user
```

`THESYS_API_KEY` is required and must remain server-side. `OPENUI_MODEL` uses
`provider/model` form and sets the server-side fallback before a user picks a
model in the app. `DEMO_USER_ID` exists only for this local demo.

This starter intentionally has no application auth, so both Cloud API routes
return `503` when `NODE_ENV=production`. Before deploying, replace
`blockUnauthenticatedProductionDemo()` with the host application's real
server-side authentication and rate limiting on both routes. Derive the token's
`user_id` from that authenticated identity, treat `threadId` as untrusted, and
verify that the same user can access the Cloud conversation before `/api/chat`
uses the server key. There is no stock `canAccessConversation` helper to leave as
a placeholder.

The demo chat route accepts one text user message, caps the request envelope at
64 KiB and message text at 32 KiB, and reconstructs the upstream item instead of
forwarding arbitrary Responses input. Extend `src/lib/cloud-request.ts` with an
explicit allowlist and limits if the product adds image or file input.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can edit the Cloud UI in `src/components/cloud-chat.tsx`, its client-only
mount in `src/app/page.tsx`, and the Cloud proxy in
`src/app/api/chat/route.ts`. Keep the Cloud UI behind the existing
`dynamic(..., { ssr: false })` boundary so Next.js does not prerender
browser-oriented Cloud dependencies.

## Switching Models

Use the model switcher in the chat header to choose a model for new messages. The starter keeps a
small curated model list in the frontend and sends the selected `provider/model` id to `/api/chat`.
The built-in list includes Gemini, GPT, Claude Sonnet, and Claude Opus options; free Gemini
variants are marked with a `Free` badge.

The built-in model ids are available on [models.dev's OpenRouter provider
list](https://models.dev/providers/openrouter/).

To set the initial server fallback, add `OPENUI_MODEL` to your `.env` file:

```bash
OPENUI_MODEL=google/gemini-3.1-pro-free
```

## SDK packages

- `@openuidev/thesys-server` — the server SDK (`artifactTool`,
  `createResponsesInstructions`) used by the `/api/chat` route.
- `@openuidev/thesys` — the React component library (`chatLibrary`, `Presentation`,
  `Report`) used by the client page and artifact renderers.
- `@openuidev/react-ui` — `AgentInterface` plus the re-exported storage, stream,
  message-format, hook, and artifact contracts. `@openuidev/react-headless`
  remains installed as its peer dependency.

## Learn More

To learn more about OpenUI, take a look at the following resources:

- [OpenUI Documentation](https://openui.com/docs) - learn about OpenUI features and API.
- [OpenUI GitHub repository](https://github.com/thesysdev/openui) - your feedback and contributions are welcome!
