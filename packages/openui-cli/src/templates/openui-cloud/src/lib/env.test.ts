import { afterEach, describe, expect, it, vi } from "vitest";
import { blockUnauthenticatedProductionDemo } from "./env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("blockUnauthenticatedProductionDemo", () => {
  it("allows the local development scaffold", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(blockUnauthenticatedProductionDemo()).toBeNull();
  });

  it("fails closed in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const response = blockUnauthenticatedProductionDemo();
    if (!response) throw new Error("Expected the production demo to be blocked");

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: {
        message:
          "This unauthenticated OpenUI Cloud demo is disabled in production. Integrate host authentication and conversation authorization first.",
      },
    });
  });
});
