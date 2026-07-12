import type { ResponseInputItem } from "openai/resources/responses/responses";
import { MODEL_OPTIONS } from "./models";

const MAX_CHAT_BODY_BYTES = 64 * 1024;
const MAX_USER_MESSAGE_BYTES = 32 * 1024;
const MAX_THREAD_ID_LENGTH = 256;
const REQUESTED_MODELS = new Set(MODEL_OPTIONS.map((model) => model.id));

type CloudChatRequest = {
  threadId: string;
  input: ResponseInputItem[];
  model?: string;
};

export type CloudChatRequestResult =
  | { ok: true; value: CloudChatRequest }
  | { ok: false; status: 400 | 413 | 415; message: string };

async function readBoundedBody(
  req: Request,
): Promise<{ ok: true; text: string } | { ok: false; status: 400 | 413; message: string }> {
  const contentLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_CHAT_BODY_BYTES) {
    return { ok: false, status: 413, message: "Request body is too large" };
  }

  const reader = req.body?.getReader();
  if (!reader) return { ok: false, status: 400, message: "Request body is required" };

  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_CHAT_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, message: "Request body is too large" };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch {
    return { ok: false, status: 400, message: "Unable to read request body" };
  }

  return { ok: true, text };
}

/**
 * Accept exactly one text user message and reconstruct the provider payload.
 * Extend this allowlist deliberately if the host enables image/file input.
 */
export async function parseCloudChatRequest(req: Request): Promise<CloudChatRequestResult> {
  const contentType = req.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return { ok: false, status: 415, message: "Content-Type must be application/json" };
  }

  const body = await readBoundedBody(req);
  if (!body.ok) return body;

  let parsed: unknown;
  try {
    parsed = JSON.parse(body.text);
  } catch {
    return { ok: false, status: 400, message: "Request body must be valid JSON" };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, status: 400, message: "Request body must be an object" };
  }

  const { threadId, input, model } = parsed as {
    threadId?: unknown;
    input?: unknown;
    model?: unknown;
  };
  if (
    typeof threadId !== "string" ||
    threadId.length === 0 ||
    threadId.length > MAX_THREAD_ID_LENGTH
  ) {
    return { ok: false, status: 400, message: "threadId is invalid" };
  }

  if (!Array.isArray(input) || input.length !== 1) {
    return { ok: false, status: 400, message: "input must contain one user message" };
  }

  const message = input[0];
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return { ok: false, status: 400, message: "input must contain one user message" };
  }

  const item = message as { type?: unknown; role?: unknown; content?: unknown };
  if (item.type !== "message" || item.role !== "user" || typeof item.content !== "string") {
    return { ok: false, status: 400, message: "input must contain one text user message" };
  }
  if (
    item.content.trim().length === 0 ||
    new TextEncoder().encode(item.content).byteLength > MAX_USER_MESSAGE_BYTES
  ) {
    return { ok: false, status: 400, message: "User message is empty or too large" };
  }

  if (model !== undefined && (typeof model !== "string" || !REQUESTED_MODELS.has(model))) {
    return { ok: false, status: 400, message: "model is invalid" };
  }

  const value: CloudChatRequest = {
    threadId,
    input: [{ type: "message", role: "user", content: item.content }],
  };
  if (typeof model === "string") value.model = model;

  return {
    ok: true,
    value,
  };
}
