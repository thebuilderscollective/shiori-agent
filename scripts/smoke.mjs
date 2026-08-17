import { chromium } from "@playwright/test";

const baseUrl = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function assertJsonRoute(path, expected) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { Accept: "application/json" },
  });
  const contentType = response.headers.get("content-type") ?? "";
  const payload = await response.json();

  assert(response.status === 200, `${path} returned HTTP ${response.status}`);
  assert(
    contentType.includes("application/json"),
    `${path} returned ${contentType || "no content type"}`,
  );
  assert(
    JSON.stringify(payload) === JSON.stringify(expected),
    `${path} returned ${JSON.stringify(payload)}`,
  );

  return {
    path,
    status: response.status,
    contentType,
    body: payload,
  };
}

async function assertBrowser(browser, viewport) {
  const page = await browser.newPage({ viewport });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ping" }).click();
  await page.getByText("Pong", { exact: true }).waitFor();

  const result = {
    viewport: `${viewport.width}x${viewport.height}`,
    title: await page.title(),
    response: await page.getByRole("status").textContent(),
  };

  await page.close();
  return result;
}

let browser;

try {
  const ping = await assertJsonRoute("/ping", { message: "pong" });
  const health = await assertJsonRoute("/health", { status: "ok" });

  browser = await chromium.launch({ headless: true });
  const browserChecks = [];
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    browserChecks.push(await assertBrowser(browser, viewport));
  }

  console.log(
    JSON.stringify(
      {
        outcome: "passed",
        checkedAt: new Date().toISOString(),
        baseUrl,
        api: [ping, health],
        browser: browserChecks,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify(
      {
        outcome: "failed",
        checkedAt: new Date().toISOString(),
        baseUrl,
        error: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
}
