import { cookies, headers } from "next/headers";

import { publicOrigin } from "@/lib/dashboard/origin";
import {
  COOKIE_PATH,
  SESSION_COOKIE,
  clearAttempts,
  issueSession,
  passwordConfigured,
  registerAttempt,
  verifyPassword,
} from "@/lib/dashboard/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  const headerList = await headers();
  const origin = publicOrigin(headerList, request.url);

  const backTo = (error?: string) => {
    const url = new URL("/dashboard", origin);
    if (error) url.searchParams.set("error", error);
    return Response.redirect(url.toString(), 303);
  };

  if (!passwordConfigured()) return backTo("unset");

  // Railway sits behind a proxy, so the client address arrives in a forwarded header.
  const client =
    headerList.get("x-forwarded-for")?.split(",")[0].trim() ??
    headerList.get("x-real-ip") ??
    "unknown";

  if (!registerAttempt(client)) return backTo("throttled");

  const form = await request.formData();
  const password = String(form.get("password") ?? "");

  // A small constant cost on every attempt, on top of argon2's own.
  await new Promise((resolve) => setTimeout(resolve, 250));

  if (!password || !verifyPassword(password)) return backTo("bad");

  clearAttempts(client);
  const session = issueSession();
  const store = await cookies();
  store.set(SESSION_COOKIE, session.value, {
    httpOnly: true,
    sameSite: "lax",
    // Derived from the forwarded protocol, not the internal one, or the cookie would
    // never carry the Secure flag in production.
    secure: origin.startsWith("https://"),
    path: COOKIE_PATH,
    maxAge: session.maxAge,
  });

  return backTo();
}
