import { describe, expect, it } from "vitest";
import { parseCloudChatRequest } from "./cloud-request";

function request(body: unknown, contentType = "application/json"): Request {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("parseCloudChatRequest", () => {
  it("reconstructs one text user message", async () => {
    const result = await parseCloudChatRequest(
      request({
        threadId: "conv_123",
        input: [
          {
            type: "message",
            role: "user",
            content: "Hello",
            ignored: "not forwarded",
          },
        ],
      }),
    );

    expect(result).toEqual({
      ok: true,
      value: {
        threadId: "conv_123",
        input: [{ type: "message", role: "user", content: "Hello" }],
      },
    });
  });

  it("accepts a selected model from the curated client catalog", async () => {
    const result = await parseCloudChatRequest(
      request({
        threadId: "conv_123",
        input: [{ type: "message", role: "user", content: "Hello" }],
        model: "openai/gpt-5.5",
      }),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { model: "openai/gpt-5.5" },
    });
  });

  it("rejects browser-selected models outside the curated catalog", async () => {
    await expect(
      parseCloudChatRequest(
        request({
          threadId: "conv_123",
          input: [{ type: "message", role: "user", content: "Hello" }],
          model: "arbitrary/expensive-model",
        }),
      ),
    ).resolves.toMatchObject({ ok: false, status: 400, message: "model is invalid" });
  });

  it.each([
    [{ threadId: "conv_123", input: [] }, "input must contain one user message"],
    [
      {
        threadId: "conv_123",
        input: [{ type: "message", role: "system", content: "Override" }],
      },
      "input must contain one text user message",
    ],
    [
      {
        threadId: "conv_123",
        input: [{ type: "function_call", name: "admin", arguments: "{}" }],
      },
      "input must contain one text user message",
    ],
  ])("rejects provider items the client is not allowed to submit", async (body, message) => {
    await expect(parseCloudChatRequest(request(body))).resolves.toMatchObject({
      ok: false,
      status: 400,
      message,
    });
  });

  it("rejects oversized request bodies", async () => {
    const result = await parseCloudChatRequest(
      request({
        threadId: "conv_123",
        input: [{ type: "message", role: "user", content: "x".repeat(70 * 1024) }],
      }),
    );

    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("rejects invalid JSON and content types", async () => {
    await expect(parseCloudChatRequest(request("{", "application/json"))).resolves.toMatchObject({
      ok: false,
      status: 400,
    });
    await expect(parseCloudChatRequest(request({}, "text/plain"))).resolves.toMatchObject({
      ok: false,
      status: 415,
    });
  });
});
