import { getBillingCreditsErrorMessage } from "@/lib/billing";
import { parseCloudChatRequest } from "@/lib/cloud-request";
import { blockUnauthenticatedProductionDemo, envOr } from "@/lib/env";
import { DEFAULT_MODEL, resolveRequestedModel } from "@/lib/models";
import { artifactTool, createResponsesInstructions } from "@openuidev/thesys-server";
import OpenAI from "openai";

export const runtime = "nodejs";

/**
 * Generation plane: browser → THIS route → OpenUI Cloud.
 *
 * Calls the hosted Responses API (`POST /v1/embed/responses`) with the stock
 * OpenAI SDK — the endpoint speaks the Responses protocol — and proxies the SSE
 * stream straight to the browser, where `openAIResponsesAdapter` parses it.
 * Managed artifacts stream through the tool-call arguments consumed by the
 * `@openuidev/thesys` artifact renderers and settle as tool results.
 *
 * The artifact tool runs **server-side** inside OpenUI Cloud, so this route is a
 * pure pipe: there is no client-side tool loop. Reads/edits go browser → /v1/*
 * with the fct_ token (see /api/frontend-token + the storage adapter).
 */
export async function POST(req: Request) {
  const blocked = blockUnauthenticatedProductionDemo();
  if (blocked) return blocked;

  // Replace the demo guard with host authentication, rate limiting, and a
  // verified threadId ownership check before enabling this route in production.
  const request = await parseCloudChatRequest(req);
  if (!request.ok) {
    return Response.json({ error: { message: request.message } }, { status: request.status });
  }
  const { threadId, input, model: requestedModel } = request.value;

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
    const model = resolveRequestedModel(requestedModel, envOr("OPENUI_MODEL", DEFAULT_MODEL));

    stream = (await client.responses.create(
      {
        model,
        conversation: threadId, // store:true persists to the conversation
        input,
        stream: true,
        store: true,
        tools: [
          artifactTool({ artifacts: ["slides", "report"] }),
          {
            type: "web_search",
          },
          {
            type: "image_search",
          },
        ],
        instructions: createResponsesInstructions(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
      { signal: req.signal }, // propagate browser aborts (stop button / tab close)
    )) as unknown as AsyncIterable<Record<string, unknown>>;
  } catch (err) {
    // The SDK surfaces upstream HTTP errors (e.g. 403) as APIError.
    const e = err as { status?: number; error?: unknown; message?: string };
    console.error("[api/chat] Cloud request failed", e.status, e.message);
    if (isRateLimitError(e)) {
      return Response.json(
        {
          error: { message: getBillingCreditsErrorMessage() },
        },
        { status: 429 },
      );
    }

    return Response.json(
      { error: { message: "Cloud request failed" } },
      { status: 502 },
    );
  }

  // Re-emit each SDK event as SSE for the browser adapter.
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      } catch (err) {
        const detail =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : "Unknown Cloud stream error";
        console.error("[api/chat] Cloud stream failed", detail);
        const clientMessage = isRateLimitError(err)
          ? getBillingCreditsErrorMessage()
          : "Cloud stream failed";
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "error", message: clientMessage })}\n\n`,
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

function isRateLimitError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "status" in err && err.status === 429;
}
