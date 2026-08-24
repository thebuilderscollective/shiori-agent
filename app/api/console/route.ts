import { runTurn } from "@/lib/agent/run";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Dev-only door into the same runTurn() the webhook uses, so the prompt can be iterated
 * without a Telegram round trip. Disabled in production: it has no authentication, and it
 * writes to the owner's real commitment store.
 */
export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_DEV_CONSOLE !== "true") {
    return Response.json({ error: "The dev console is disabled here." }, { status: 404 });
  }

  let body: { text?: string; chatId?: string };
  try {
    body = (await request.json()) as { text?: string; chatId?: string };
  } catch {
    return Response.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  const text = body.text?.trim();
  if (!text) {
    return Response.json({ error: "Send some text." }, { status: 400 });
  }

  try {
    const result = await runTurn({
      // A separate chat id so console experiments don't pollute the Telegram thread.
      chatId: body.chatId?.trim() || "console",
      telegramUserId: env.telegramOwnerUserId,
      text,
      source: "console",
    });
    return Response.json(result);
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "The run failed." },
      { status: 500 },
    );
  }
}
