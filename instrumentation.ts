/**
 * Next.js loads this before any application code, which is the earliest point at which
 * the OpenTelemetry pipeline can be started.
 *
 * The actual wiring lives in `lib/observability/setup.ts` because this file is bundled
 * separately from the route handlers — see the comment there for why that matters.
 */
export async function register(): Promise<void> {
  // The edge runtime has neither the OTel Node SDK nor pg; only instrument the server.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { ensureObservability } = await import("@/lib/observability/setup");
  await ensureObservability();
}
