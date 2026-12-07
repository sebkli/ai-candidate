import { test, expect, type Page } from "@playwright/test";

const firstQuestion = "Jakie są Twoje główne technologie frontendowe?";
const answer = {
  answer: "Moje główne technologie to React, Next.js, TypeScript i JavaScript.",
  sources: ["profile_summary"],
  status: "answered",
};
const usage = {
  total: { limit: 200, used: 0, remaining: 200 },
  window: { limit: 10, used: 0, remaining: 10, resets_in_seconds: 0 },
};

async function authorize(page: Page) {
  await page
    .getByLabel("Token dostępu", { exact: true })
    .fill("test-session-token");
  await page.getByRole("button", { name: "Połącz z czatem" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("sends security headers for HTML, static files and protected API responses", async ({
  request,
}) => {
  for (const [path, status] of [
    ["/", 200],
    ["/openapi.json", 200],
    ["/api/v1/usage", 401],
  ] as const) {
    const response = await request.get(path);
    expect(response.status()).toBe(status);
    const headers = response.headers();
    expect(headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
    expect(headers["x-content-type-options"]).toBe("nosniff");
    if (status === 401) expect(headers["cache-control"]).toContain("no-store");
  }
});

test("validates access, sends a follow-up, and retries the same payload once", async ({
  page,
}) => {
  await page.route("**/api/v1/usage", (route) =>
    route.fulfill({ json: usage }),
  );
  const requests: {
    message: string;
    history: { role: string; content: string }[];
  }[] = [];
  await page.route("**/api/v1/chat", async (route) => {
    expect(route.request().headers().authorization).toBe(
      "Bearer test-session-token",
    );
    requests.push(route.request().postDataJSON());
    if (requests.length === 2)
      await route.fulfill({
        status: 503,
        json: { error: "provider_unavailable" },
      });
    else await route.fulfill({ json: answer });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Technologie/ }).click();
  await authorize(page);
  await expect(page.getByText("Profil zawodowy")).toBeVisible();
  const input = page.getByRole("textbox", { name: "Twoje pytanie" });
  await input.fill("A w jakim projekcie?");
  await input.press("Enter");
  await page.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(page.getByText(answer.answer, { exact: true })).toHaveCount(2);
  await expect(
    page.getByText("A w jakim projekcie?", { exact: false }).first(),
  ).toBeVisible();
  expect(requests).toHaveLength(3);
  expect(requests[1].history).toEqual([
    { role: "user", content: firstQuestion },
    { role: "assistant", content: answer.answer },
  ]);
  expect(requests[2]).toEqual(requests[1]);
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.getByRole("button", { name: "Nowa rozmowa" }).click();
  await expect(
    page.getByRole("heading", { name: "Zapytaj kandydata." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Połączono" })).toBeVisible();
});

test("keeps a mobile draft when access fails or is cancelled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.route("**/api/v1/usage", (route) =>
    route.fulfill({ status: 401, json: { error: "unauthorized" } }),
  );
  await page.goto("/");
  const input = page.getByRole("textbox", { name: "Twoje pytanie" });
  await input.fill("Pierwszy wiersz");
  await input.press("Shift+Enter");
  await input.press("x");
  await expect(input).toHaveValue("Pierwszy wiersz\nx");
  await page.getByRole("button", { name: "Wyślij pytanie" }).click();
  await page
    .getByLabel("Token dostępu", { exact: true })
    .fill("expired-demo-token");
  await page.getByRole("button", { name: "Połącz z czatem" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "wygasł",
  );
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("Pierwszy wiersz\nx");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("recovers an expired session and handles an exhausted budget", async ({
  page,
}) => {
  await page.route("**/api/v1/usage", (route) =>
    route.fulfill({ json: usage }),
  );
  let calls = 0;
  await page.route("**/api/v1/chat", (route) => {
    calls++;
    return calls === 1
      ? route.fulfill({ status: 401, json: { error: "unauthorized" } })
      : route.fulfill({ status: 429, json: { error: "budget_exhausted" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Projekty/ }).click();
  await authorize(page);
  await page.getByRole("button", { name: "Podaj token" }).click();
  await authorize(page);
  await expect(page.getByRole("log").getByRole("alert")).toContainText(
    "Wyczerpano pulę",
  );
  await expect(page.getByRole("article")).toHaveCount(1);
  await page
    .getByRole("textbox", { name: "Twoje pytanie" })
    .fill("Kolejne pytanie");
  await expect(
    page.getByRole("button", { name: "Wyślij pytanie" }),
  ).toBeDisabled();
  expect(calls).toBe(2);
});

for (const limit of ["total", "window"] as const) {
  test(`keeps the draft when the ${limit} quota is exhausted at sign-in`, async ({
    page,
  }) => {
    await page.clock.install();
    const counters = {
      ...usage,
      [limit]: {
        ...usage[limit],
        used: usage[limit].limit,
        remaining: 0,
        ...(limit === "window" && { resets_in_seconds: 30 }),
      },
    };
    await page.route("**/api/v1/usage", (route) =>
      route.fulfill({ json: counters }),
    );
    let calls = 0;
    await page.route("**/api/v1/chat", (route) => {
      calls++;
      return route.fulfill({ json: answer });
    });
    await page.goto("/");
    await page.getByRole("button", { name: /Technologie/ }).click();
    await authorize(page);
    await expect(
      page.getByRole("textbox", { name: "Twoje pytanie" }),
    ).toHaveValue(firstQuestion);
    const send = page.getByRole("button", { name: "Wyślij pytanie" });
    await expect(send).toBeDisabled();
    expect(calls).toBe(0);
    if (limit === "window") {
      await page.clock.fastForward(30_000);
      await send.click();
      await expect(page.getByText(answer.answer)).toBeVisible();
      expect(calls).toBe(1);
    }
  });
}

test("respects the rate-limit window and keeps one question after retry", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/api/v1/usage", (route) =>
    route.fulfill({ json: usage }),
  );
  let calls = 0;
  await page.route("**/api/v1/chat", (route) => {
    calls++;
    return calls === 1
      ? route.fulfill({
          status: 429,
          headers: { "Retry-After": "60" },
          json: { error: "rate_limited" },
        })
      : route.fulfill({ json: answer });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Technologie/ }).click();
  await authorize(page);
  await expect(page.getByRole("button", { name: /Poczekaj/ })).toBeDisabled();
  await page.clock.fastForward(60_000);
  await page.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(page.getByText(answer.answer)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(1);
  expect(calls).toBe(2);
});
