import { cookies, headers } from "next/headers";

import {
  SESSION_COOKIE,
  TOKEN_COOKIE,
  sessionValid,
  tokenValid,
} from "@/lib/dashboard/auth";
import { publicOrigin } from "@/lib/dashboard/origin";
import { issueState } from "@/lib/google/crypto";
import { authUrl } from "@/lib/google/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Begins the consent flow. Gated behind the same dashboard auth: the callback also checks
 * the Google account matches GOOGLE_OWNER_EMAIL, but there is no reason to let a stranger
 * start a flow at all.
 */
export async function GET(request: Request): Promise<Response> {
  const store = await cookies();
  const authorised =
    tokenValid(store.get(TOKEN_COOKIE)?.value) ||
    sessionValid(store.get(SESSION_COOKIE)?.value);

  if (!authorised) return new Response("Not found", { status: 404 });

  const headerList = await headers();
  const origin = publicOrigin(headerList, request.url);

  return Response.redirect(authUrl(origin, issueState()), 302);
}
