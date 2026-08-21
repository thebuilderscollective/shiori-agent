import { headers } from "next/headers";

import { publicOrigin } from "@/lib/dashboard/origin";
import { ensureOwner } from "@/lib/domain/commitments";
import { env } from "@/lib/env";
import { stateValid } from "@/lib/google/crypto";
import { exchangeCode, SCOPES } from "@/lib/google/oauth";
import { forgetCachedToken, saveCredentials } from "@/lib/google/repository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const headerList = await headers();
  const origin = publicOrigin(headerList, request.url);
  const incoming = new URL(request.url);

  const back = (params: Record<string, string>) => {
    const url = new URL("/dashboard", origin);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return Response.redirect(url.toString(), 303);
  };

  if (incoming.searchParams.get("error")) {
    return back({ google: "denied" });
  }

  // Proves this callback belongs to a flow this server started.
  if (!stateValid(incoming.searchParams.get("state"))) {
    return back({ google: "state" });
  }

  const code = incoming.searchParams.get("code");
  if (!code) return back({ google: "nocode" });

  try {
    const exchange = await exchangeCode(code, origin);

    // Single-owner product. Without this check, anyone who reached the consent screen
    // could attach *their* calendar to this agent.
    const expected = env.googleOwnerEmail?.toLowerCase();
    const actual = exchange.email?.toLowerCase();
    if (expected && actual && actual !== expected) {
      console.warn(`[google] rejected consent from ${actual}; expected ${expected}`);
      return back({ google: "wrong_account" });
    }

    // Google only returns a refresh token when one is newly issued. `prompt=consent`
    // forces that, but guard anyway rather than storing nothing and appearing connected.
    if (!exchange.refreshToken) {
      return back({ google: "no_refresh_token" });
    }

    const missing = SCOPES.filter(
      (scope) => scope !== "openid" && scope !== "email" && !exchange.scopes.includes(scope),
    );
    if (missing.length > 0) {
      console.warn(`[google] consent granted without: ${missing.join(", ")}`);
      return back({ google: "missing_scopes" });
    }

    const owner = await ensureOwner(env.telegramOwnerUserId, env.ownerTimeZone);
    await saveCredentials({
      ownerId: owner.id,
      email: actual ?? expected ?? "unknown",
      refreshToken: exchange.refreshToken,
      scopes: exchange.scopes,
    });
    forgetCachedToken(owner.id);

    return back({ google: "connected" });
  } catch (error) {
    console.error("[google] callback failed:", error);
    return back({ google: "failed" });
  }
}
