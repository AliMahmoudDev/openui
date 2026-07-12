export function envOr(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

/**
 * The generated Cloud app is intentionally an unauthenticated local demo.
 * Keep unchanged deployments fail-closed until the host replaces this guard
 * with real authentication, rate limiting, and conversation authorization.
 */
export function blockUnauthenticatedProductionDemo(): Response | null {
  if (process.env.NODE_ENV !== "production") return null;

  return Response.json(
    {
      error: {
        message:
          "This unauthenticated OpenUI Cloud demo is disabled in production. Integrate host authentication and conversation authorization first.",
      },
    },
    {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
