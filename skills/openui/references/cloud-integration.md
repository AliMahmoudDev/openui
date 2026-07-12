# Integrate OpenUI Cloud into an Existing Project

Use this runbook to add the stock OpenUI Cloud Agent Interface to an existing React application. Use the host application's framework, package manager, route conventions, authentication, layout, and design system. The exact first-party Next.js implementation lives in `packages/openui-cli/src/templates/openui-cloud` when this skill is used inside the OpenUI repository.

## Contents

1. [Supported Contract](#supported-contract)
2. [Audit the Host](#audit-the-host)
3. [Install and Configure](#install-and-configure)
4. [Wire the Client](#wire-the-client)
5. [Authorize Cloud Conversations](#authorize-cloud-conversations)
6. [Add the Generation Proxy](#add-the-generation-proxy)
7. [Add the Frontend Token Route](#add-the-frontend-token-route)
8. [Adapt Beyond Next.js](#adapt-beyond-nextjs)
9. [Verify](#verify)

## Supported Contract

The verified happy path provides:

- React `AgentInterface` backed by OpenUI Cloud.
- Cloud conversation and artifact persistence.
- The managed `chatLibrary` component set.
- Managed report and presentation artifacts.
- A server-side Responses proxy and a server-side frontend-token mint.

Do not imply that a browser-only app can safely integrate Cloud: it needs a trusted server boundary. Treat custom Cloud tool execution, historical data import, and generation with a custom component library as separate capabilities that require current first-party support. No stock `canAccessConversation` helper exists; a production generation proxy also needs the explicit ownership design below.

## Audit the Host

Before editing:

1. Detect the package manager and installed React/Next versions.
2. Find the correct client route or component where chat belongs; do not replace the application root unless requested.
3. Find the server route convention and runtime. Prefer a Node-compatible runtime for the OpenAI SDK recipe.
4. Identify the host's server-side authentication API and stable end-user id.
5. Identify how the host can authorize a Cloud `threadId` for that user. Prefer a host-owned mapping. Otherwise verify membership through the same user's frontend-token-scoped Cloud conversation list. If neither path is supported by the installed version, leave generation disabled in production and report the blocker.
6. Inventory existing chat state, rate limits, routes, CSP/proxy rules, styles, themes, tools, and artifact behavior.
7. Inspect installed `@openuidev/*` declarations when they differ from the repository template.

## Install and Configure

Add only missing packages using the host package manager. The canonical Cloud template uses:

```text
@openuidev/lang-core
@openuidev/react-headless
@openuidev/react-lang
@openuidev/react-ui
@openuidev/thesys
@openuidev/thesys-server
openai
zod
zustand@^4.5.5
```

`@openuidev/react-ui` re-exports headless APIs, but keep `@openuidev/react-headless` installed when required as a peer dependency. Import the re-exported APIs from `@openuidev/react-ui` in React UI applications.

Configure server-only environment values:

```bash
THESYS_API_KEY=sk-th-your-key
OPENUI_MODEL=google/gemini-3.1-pro-free
```

Use a current supported `provider/model` value for `OPENUI_MODEL`; prefer the generated template or console over a stale hardcoded list. A scaffold may also use `DEMO_USER_ID=demo-user`, but production must derive the user id from authenticated server state.

## Wire the Client

In Next.js, keep the existing page/layout as a server component so it can retain
server-side authentication and the product shell. Put the dynamic import in a
small client loader, and keep the Cloud UI plus all `@openuidev/thesys` imports
in a second client component. A `"use client"` directive by itself still lets
Next prerender the module and can break on browser-oriented Cloud dependencies.

```tsx
// app/assistant/cloud-agent-loader.tsx
"use client";

import dynamic from "next/dynamic";

const CloudAgent = dynamic(() => import("./cloud-agent"), { ssr: false });

export default function CloudAgentLoader() {
  return <CloudAgent />;
}
```

Import that loader from the existing server page instead of replacing the page.
Apply the host's normal server auth guard there when its parent layout does not
already enforce authentication. Put the Cloud implementation beside it in
`app/assistant/cloud-agent.tsx`. Import each stylesheet once.

```tsx
"use client";

import "@openuidev/react-ui/components.css";
import "@openuidev/thesys/styles.css";

import {
  AgentInterface,
  defineArtifactCategories,
  openAIConversationMessageFormat,
  openAIResponsesAdapter,
  type ChatLLM,
} from "@openuidev/react-ui";
import {
  chatLibrary,
  presentationArtifactRenderer,
  reportArtifactRenderer,
  useOpenuiCloudStorage,
} from "@openuidev/thesys";

const artifacts = defineArtifactCategories([
  { name: "Presentations", renderers: [presentationArtifactRenderer] },
  { name: "Reports", renderers: [reportArtifactRenderer] },
]);

const llm: ChatLLM = {
  send: ({ threadId, messages, signal }) =>
    fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId,
        input: openAIConversationMessageFormat.toApi(messages.slice(-1)),
      }),
      signal,
    }),
  streamProtocol: openAIResponsesAdapter(),
};

export default function CloudAgent() {
  const storage = useOpenuiCloudStorage({
    token: "/api/frontend-token",
    features: { artifact: true },
  });

  return (
    <AgentInterface
      llm={llm}
      storage={storage}
      componentLibrary={chatLibrary}
      {...artifacts}
      agentName="My Agent"
    />
  );
}
```

Preserve the host's routing, slots, theme, logo, starters, and layout. The Cloud-specific changes are the `llm`, `storage`, component library, artifact props, and Cloud stylesheet.

## Authorize Cloud Conversations

The frontend token scopes browser storage calls to a `user_id`, but `/api/chat`
uses the server key. Possession of a `threadId` is therefore not sufficient
authorization for the generation proxy.

Use one of these designs:

1. **Host-owned mapping:** create conversations through a trusted server path and
   transactionally store `{ conversationId, ownerUserId }` in the host database.
   This is the preferred constant-time check at scale.
2. **Frontend-token verification:** authenticate the request, mint a frontend
   token for that exact user id, and confirm that `threadId` appears in the
   token-scoped Cloud conversation list. Cache a positive result in a host-owned
   mapping when appropriate.

Do not add a browser endpoint that merely “claims” a supplied id; without an
independent Cloud check, a malicious user could claim another user's id. The
following server-only helper implements the second design using the same storage
contract as `useOpenuiCloudStorage()`:

```ts
// lib/openui-cloud.server.ts
type FrontendToken = { token: string; expires_at: number };
type ConversationPage = {
  data: Array<{ id: string }>;
  has_more?: boolean;
  last_id?: string;
};

export async function mintCloudFrontendToken(userId: string): Promise<FrontendToken> {
  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey) throw new Error("THESYS_API_KEY is not configured");

  const response = await fetch("https://api.thesys.dev/v1/frontend-tokens", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ user_id: userId }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Cloud frontend-token mint failed with ${response.status}`);
  }
  return (await response.json()) as FrontendToken;
}

export async function userCanAccessCloudConversation(
  userId: string,
  threadId: string,
): Promise<boolean> {
  const { token } = await mintCloudFrontendToken(userId);
  let after: string | undefined;

  for (let pageNumber = 0; pageNumber < 50; pageNumber += 1) {
    const query = new URLSearchParams({ limit: "100" });
    if (after) query.set("after", after);

    const response = await fetch(`https://api.thesys.dev/v1/conversations?${query.toString()}`, {
      headers: { "x-thesys-frontend-token": token },
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Cloud conversation verification failed with ${response.status}`);
    }

    const page = (await response.json()) as ConversationPage;
    if (!Array.isArray(page.data)) {
      throw new Error("Cloud conversation verification returned an invalid page");
    }
    if (page.data.some((conversation) => conversation.id === threadId)) return true;
    if (!page.has_more) return false;
    if (!page.last_id) {
      throw new Error("Cloud conversation verification returned an invalid cursor");
    }
    after = page.last_id;
  }

  throw new Error("Cloud conversation verification exceeded the pagination limit");
}
```

The list check is a safe bootstrap, not an ideal hot-path database. For large
accounts, use it to backfill a verified host mapping or mediate conversation
creation through the server. If the installed package no longer supports this
frontend-token list contract and the host has no ownership mapping, do not emit
placeholder authorization or call the production integration complete.

## Add the Generation Proxy

For Next.js App Router, add or adapt `app/api/chat/route.ts`. API routes do not
inherit page/layout auth: authenticate and rate-limit this route independently.
Validate input, authorize the untrusted `threadId` for the authenticated user,
keep the key server-side, forward the abort signal, and return Responses SSE
without converting protocols.

Create a server-only `parseCloudChatRequest(req)` helper before enabling the
route. The canonical implementation is
`packages/openui-cli/src/templates/openui-cloud/src/lib/cloud-request.ts`. It
must read the request stream with a byte limit, require JSON, accept a bounded
`threadId`, allow exactly one bounded text item with
`{ type: "message", role: "user" }`, and reconstruct the provider item from
those allowlisted fields. Do not forward the browser's `ResponseInputItem[]`
verbatim: it could contain system, developer, function-call, or oversized input.
If the product supports images or files, extend the allowlist and size limits
deliberately instead of weakening it to the entire Responses union.

```ts
import { getAuthenticatedUserId } from "@/lib/auth.server";
import { parseCloudChatRequest } from "@/lib/cloud-request";
import { userCanAccessCloudConversation } from "@/lib/openui-cloud.server";
import { artifactTool, createResponsesInstructions } from "@openuidev/thesys-server";
import OpenAI from "openai";

export async function POST(req: Request) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) return Response.json({ error: { message: "Unauthorized" } }, { status: 401 });

  const request = await parseCloudChatRequest(req);
  if (!request.ok) {
    return Response.json({ error: { message: request.message } }, { status: request.status });
  }
  const { threadId, input } = request.value;

  let authorized: boolean;
  try {
    authorized = await userCanAccessCloudConversation(userId, threadId);
  } catch (error) {
    console.error("[api/chat] Unable to verify Cloud conversation ownership", error);
    return Response.json(
      { error: { message: "Unable to verify conversation access" } },
      { status: 503 },
    );
  }
  if (!authorized) {
    return Response.json({ error: { message: "Forbidden" } }, { status: 403 });
  }

  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: { message: "THESYS_API_KEY is not configured" } },
      { status: 500 },
    );
  }

  const client = new OpenAI({
    baseURL: "https://api.thesys.dev/v1/embed",
    apiKey,
  });

  let stream: AsyncIterable<Record<string, unknown>>;
  try {
    stream = (await client.responses.create(
      {
        model: process.env.OPENUI_MODEL || "google/gemini-3.1-pro-free",
        conversation: threadId,
        input,
        stream: true,
        store: true,
        tools: [artifactTool({ artifacts: ["slides", "report"] })],
        instructions: createResponsesInstructions(),
        // The Cloud artifact tool extends the stock OpenAI Responses tool union.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
      { signal: req.signal },
    )) as unknown as AsyncIterable<Record<string, unknown>>;
  } catch (error) {
    const upstream = error as { status?: number; error?: unknown; message?: string };
    console.error("[api/chat] Cloud request failed", upstream.status, upstream.message);
    return Response.json(
      { error: { message: "Cloud request failed" } },
      { status: upstream.status === 429 ? 429 : 502 },
    );
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[api/chat] Cloud stream failed", message);
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "error", message: "Cloud stream failed" })}\n\n`,
          ),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
```

Adapt the `getAuthenticatedUserId` import to the application's real server auth
API and apply its normal rate limiter. A host-owned ownership lookup may replace
the frontend-token list helper. Copy or adapt the canonical bounded request
parser rather than replacing it with `req.json()` plus a type assertion. Keep
the compatibility cast scoped to this request object. Use the exact cast required
by the installed OpenAI SDK and `@openuidev/thesys-server` versions; do not weaken
unrelated types across the host application.

## Add the Frontend Token Route

The route must mint a token for the authenticated user and use the host's normal
rate limiter. API routes do not inherit page/layout auth. Never accept the
authoritative `user_id` from an untrusted request body.

```ts
import { getAuthenticatedUserId } from "@/lib/auth.server";
import { mintCloudFrontendToken } from "@/lib/openui-cloud.server";

export async function POST(req: Request) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) return Response.json({ error: { message: "Unauthorized" } }, { status: 401 });

  let frontendToken: { token: string; expires_at: number };
  try {
    frontendToken = await mintCloudFrontendToken(userId);
  } catch (error) {
    console.error("[frontend-token] Cloud rejected token mint", error);
    return Response.json({ error: { message: "Unable to mint frontend token" } }, { status: 502 });
  }

  return Response.json(frontendToken, { headers: { "Cache-Control": "private, no-store" } });
}
```

Adapt `getAuthenticatedUserId` to the project's real server-side session lookup.
The token route and generation-route ownership check must derive exactly the
same stable user id. The generated template uses `DEMO_USER_ID` only in local
development and returns `503` from both routes in production until its demo
guard is replaced with real authentication and authorization.

## Adapt Beyond Next.js

Keep the same contracts in other server frameworks:

- Client `ChatLLM.send` posts `{ threadId, input }` to the host server.
- The generation endpoint validates input, calls `POST https://api.thesys.dev/v1/embed/responses` or the equivalent OpenAI SDK base URL, and streams SSE unchanged.
- The token endpoint resolves the user from trusted server auth, calls `POST https://api.thesys.dev/v1/frontend-tokens`, and returns `{ token, expires_at }`.
- The generation endpoint verifies the untrusted conversation id through a host mapping or the authenticated user's frontend-token-scoped Cloud list.
- The browser never receives `THESYS_API_KEY`.
- If the host uses a restrictive CSP, allow `https://api.thesys.dev` in
  `connect-src` for the browser-to-Cloud storage plane.

The managed client packages are React packages. Do not promise a Vue, Svelte, React Native, or browser-only Cloud client without a current first-party example or package contract.

## Verify

1. Run formatter, typecheck, tests, and a production build.
2. In Next.js, confirm the Cloud implementation is loaded through
   `dynamic(..., { ssr: false })` and run the actual production bundler.
3. Confirm `THESYS_API_KEY` appears only in server code and environment documentation.
4. Confirm `messages.slice(-1)`, `conversation: threadId`, `stream: true`, and `store: true` remain intact.
5. Confirm `openAIResponsesAdapter()` is paired with `openAIConversationMessageFormat`.
6. Test invalid JSON/content type, request and message size limits, non-user/provider input injection, missing configuration, token-mint failure, Cloud 4xx/5xx, abort, and stream close.
7. Verify logged-out requests receive `401` from both routes and rate limits apply.
8. Verify ownership-check failures return a service error rather than accidentally authorizing or misreporting them as `403`.
9. Verify a user cannot proxy generation into another user's `threadId`, then confirm two authenticated users receive isolated thread lists.
10. With an authorized test key, stream a reply, reload the page to verify persistence, then create and open one report or presentation.
