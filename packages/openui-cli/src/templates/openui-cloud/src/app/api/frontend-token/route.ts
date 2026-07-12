import { blockUnauthenticatedProductionDemo, envOr } from "@/lib/env";

export const runtime = "nodejs";

export async function POST() {
  const blocked = blockUnauthenticatedProductionDemo();
  if (blocked) return blocked;

  // Demo identity only. In production, derive user_id from the host app's
  // authenticated server-side session; never trust a browser-supplied user id.
  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: { message: "THESYS_API_KEY is not configured" } },
      { status: 500 },
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`https://api.thesys.dev/v1/frontend-tokens`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ user_id: envOr("DEMO_USER_ID", "demo-user") }),
      cache: "no-store",
    });
  } catch (error) {
    console.error("[frontend-token] mint request failed", error);
    return Response.json({ error: { message: "Unable to mint frontend token" } }, { status: 502 });
  }

  if (!upstream.ok) {
    const errText = await upstream
      .text()
      .catch(() => "There was an error in the response from the upstream service.");
    console.error("[frontend-token] mint failed:", upstream.status, errText);
    return Response.json({ error: { message: "Unable to mint frontend token" } }, { status: 502 });
  }

  const { token, expires_at } = (await upstream.json()) as { token: string; expires_at: number };
  return Response.json(
    { token, expires_at },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
