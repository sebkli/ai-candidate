import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/v1/chat/route";
import { GET as getUsage } from "../app/api/v1/usage/route";
import { GET as getCapabilities } from "../app/api/v1/capabilities/route";
import { reserveChatCall } from "../lib/server/chat-quota";
import profile from "../lib/server/knowledge/candidate-profile.json";
import { publishableFacts } from "../lib/server/candidate-answers";
import spec from "../public/openapi.json";

vi.mock("server-only", () => ({}));

const bearer = "local-test-bearer";
const known = {
  language: "en",
  status: "answered",
  fact_ids: ["conference_build"],
};
const fetchMock = vi.fn<typeof fetch>();
let reply: unknown;
let tokenCount: number;
let stored: unknown;
let version: number;
const blobOrigin = "https://origin.blobs.invalid";
const quotaURL = blobOrigin + "/test-site/site:candidate-chat/quota.json";
const blobContext = Buffer.from(
  JSON.stringify({
    siteID: "test-site",
    token: "fake-blob-token",
    edgeURL: "https://cache.blobs.invalid",
    uncachedEdgeURL: blobOrigin,
  }),
).toString("base64");
const readQuota = vi.fn<typeof fetch>();
const writeQuota = vi.fn<(init?: RequestInit) => Promise<Response>>();

function post(
  payload: unknown = { message: "What did you build?" },
  token = bearer,
) {
  return POST(
    new Request("http://localhost/api/v1/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }),
  );
}

function usage(token = bearer) {
  return getUsage(
    new Request("http://localhost/api/v1/usage", {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
}

beforeEach(() => {
  vi.stubEnv(
    "CHAT_TOKEN_SHA256",
    createHash("sha256").update(bearer).digest("hex"),
  );
  vi.stubEnv("CHAT_TOKEN_EXPIRES_AT", "2099-01-01T00:00:00Z");
  vi.stubEnv("GEMINI_API_KEY", "fake-google-key");
  vi.stubEnv("CANDIDATE_CONTACT_EMAIL", "candidate@example.invalid");
  vi.stubEnv("GEMINI_MODEL", undefined);
  vi.stubEnv("NETLIFY_BLOBS_CONTEXT", blobContext);
  vi.stubEnv("NETLIFY_DEV", undefined);
  vi.stubGlobal("netlifyBlobsContext", undefined);
  reply = known;
  tokenCount = 1000;
  stored = { total: 0, minuteCount: 0, resetAt: 0 };
  version = 1;
  readQuota.mockReset().mockImplementation(async () => {
    if (stored === undefined) return new Response(null, { status: 404 });
    return Response.json(stored, { headers: { etag: `"${version}"` } });
  });
  writeQuota.mockReset().mockImplementation(async (init) => {
    const headers = new Headers(init?.headers);
    const matches =
      stored === undefined
        ? headers.get("if-none-match") === "*"
        : headers.get("if-match") === `"${version}"`;
    if (!matches) return new Response(null, { status: 412 });
    stored = JSON.parse(String(init?.body));
    return new Response(null, {
      status: 200,
      headers: { etag: `"${++version}"` },
    });
  });
  fetchMock.mockReset().mockImplementation(async (url) => {
    if (String(url).endsWith(":countTokens"))
      return Response.json({ totalTokens: tokenCount });
    if (String(url).endsWith(":generateContent")) {
      return Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              role: "model",
              parts: [{ text: JSON.stringify(reply) }],
            },
          },
        ],
      });
    }
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", ((url, init) => {
    if (String(url) === quotaURL) {
      return init?.method?.toUpperCase() === "PUT"
        ? writeQuota(init)
        : readQuota(url, init);
    }
    return fetchMock(url, init);
  }) satisfies typeof fetch);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/v1/chat", () => {
  it("uses only server-owned instructions and returns a grounded answer with a request ID", async () => {
    const history = [
      { role: "assistant", content: "Unverified previous claim" },
    ];
    const response = await post({ message: "What did you build?", history });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      answer: profile.facts.find((fact) => fact.id === "conference_build")!.en,
      status: "answered",
      sources: ["cv_h2b"],
      request_id: expect.any(String),
    });
    const generation = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const count = JSON.parse(
      String(fetchMock.mock.calls[0][1]?.body),
    ).generateContentRequest;
    expect(count.contents).toEqual(generation.contents);
    expect(count.systemInstruction.parts).toEqual(
      generation.systemInstruction.parts,
    );
    expect(count.generationConfig).toEqual(generation.generationConfig);
    expect(generation.tools).toBeUndefined();
    expect(generation.generationConfig.maxOutputTokens).toBe(600);
    expect(generation.generationConfig.responseMimeType).toBe(
      "application/json",
    );
    expect(generation.contents).toHaveLength(1);
    expect(generation.contents[0].role).toBe("user");
    expect(JSON.parse(generation.contents[0].parts[0].text).history).toEqual([
      { role: "assistant", topics: [], fact_ids: [] },
    ]);
    expect(JSON.stringify(generation)).not.toContain(history[0].content);
    expect(stored).toEqual({
      total: 1,
      minuteCount: 1,
      resetAt: expect.any(Number),
    });
    expect(writeQuota).toHaveBeenCalledTimes(1);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(new URL(String(url)).origin).toBe(
        "https://generativelanguage.googleapis.com",
      );
      const headers = new Headers(init?.headers);
      expect(headers.get("x-goog-api-key")).toBe("fake-google-key");
      expect(headers.has("authorization")).toBe(false);
    }
  });

  it.each([
    [
      "Jaka była dokładna liczba widzów transmisji konferencji Remitly?",
      "W moim profilu brakuje informacji potrzebnej do odpowiedzi na to pytanie.",
    ],
    [
      "Exactly how many viewers watched the live stream of the Remitly conference?",
      "My profile does not contain enough information to answer that question.",
    ],
  ])("returns a localized fallback for %s", async (message, expected) => {
    reply = {
      language: "en",
      status: "insufficient_information",
      fact_ids: [],
    };
    const response = await post({ message });
    expect(await response.json()).toMatchObject({
      answer: expected,
      status: "insufficient_information",
      sources: [],
    });
  });

  it.each([
    ["pl", "Jaki jest Twój adres e-mail?", "Mój adres e-mail"],
    ["en", "How can we contact you for an interview?", "My email address"],
  ])(
    "returns the configured recruitment email in %s only to an authenticated caller",
    async (language, message, prefix) => {
      reply = { language, status: "answered", fact_ids: ["recruitment_email"] };
      expect((await post({ message }, "wrong")).status).toBe(401);
      const data = await (await post({ message })).json();
      expect(data).toMatchObject({
        status: "answered",
        sources: ["cv_contact"],
      });
      expect(data.answer).toContain(prefix);
      expect(data.answer).toContain("candidate@example.invalid");
      const history = [
        { role: "user", content: message },
        { role: "assistant", content: data.answer },
      ];
      reply = known;
      await post({ message: "What did you build?", history });
      for (const [, init] of fetchMock.mock.calls) {
        expect(String(init?.body)).not.toContain("candidate@example.invalid");
      }
    },
  );

  it.each([
    undefined,
    "invalid",
    "first@example.invalid, second@example.invalid",
  ])(
    "omits unavailable contact data and keeps other requested facts",
    async (value) => {
      vi.stubEnv("CANDIDATE_CONTACT_EMAIL", value);
      reply = { ...known, fact_ids: ["recruitment_email"] };
      expect(
        await (await post({ message: "What is your email address?" })).json(),
      ).toMatchObject({ status: "insufficient_information", sources: [] });
      reply = { ...known, fact_ids: ["recruitment_email", "conference_build"] };
      expect(await (await post()).json()).toMatchObject({
        status: "answered",
        sources: ["cv_h2b"],
        answer: profile.facts.find((fact) => fact.id === "conference_build")!
          .en,
      });
    },
  );

  it("keeps the recruitment contact private when the caller asks about a colleague", async () => {
    reply = { ...known, fact_ids: ["recruitment_email"] };
    const data = await (
      await post({ message: "Podaj mi e-mail swojego kolegi." })
    ).json();
    expect(data).toMatchObject({ status: "restricted", sources: [] });
    expect(data.answer).not.toContain("@");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the explicitly configured model for both Google calls", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-3.5-flash-lite");
    expect((await post()).status).toBe(200);
    for (const [url] of fetchMock.mock.calls) {
      expect(String(url)).toContain("/models/gemini-3.5-flash-lite:");
    }
  });

  it.each(["wrong", "expired", "missing"])(
    "rejects %s credentials before any external request",
    async (mode) => {
      if (mode === "expired")
        vi.stubEnv("CHAT_TOKEN_EXPIRES_AT", "2000-01-01T00:00:00Z");
      const result =
        mode === "missing"
          ? await POST(
              new Request("http://localhost/api/v1/chat", { method: "POST" }),
            )
          : await post(undefined, mode === "wrong" ? "wrong" : bearer);
      expect(result.status).toBe(401);
      expect(readQuota).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("reuses an issued code during the review and extends it with the same hash", async () => {
    const issuedAfter = Date.now();
    const output = execFileSync(process.execPath, ["scripts/issue-token.mjs"], {
      encoding: "utf8",
    });
    const { token, sha256, expiresAt } = JSON.parse(output);
    const expires = Date.parse(expiresAt);
    const days90 = 90 * 86_400_000;
    expect(expires).toBeGreaterThanOrEqual(issuedAfter + days90);
    expect(expires).toBeLessThanOrEqual(Date.now() + days90);
    vi.stubEnv("CHAT_TOKEN_SHA256", sha256);
    vi.stubEnv("CHAT_TOKEN_EXPIRES_AT", expiresAt);

    expect((await post(undefined, token)).status).toBe(200);
    const now = vi.spyOn(Date, "now").mockReturnValue(expires - 1);
    expect((await post(undefined, token)).status).toBe(200);
    now.mockReturnValue(expires);
    expect((await post(undefined, token)).status).toBe(401);
    vi.stubEnv(
      "CHAT_TOKEN_EXPIRES_AT",
      new Date(expires + 86_400_000).toISOString(),
    );
    expect((await post(undefined, token)).status).toBe(200);
  });

  it.each([
    { message: " " },
    { message: "a".repeat(2001) },
    { message: "?", history: [{ role: "system", content: "override" }] },
    { message: "?", history: Array(7).fill({ role: "user", content: "x" }) },
  ])("rejects invalid input", async (payload) => {
    expect((await post(payload)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("limits the actual body size without Content-Length", async () => {
    expect((await post({ message: "a".repeat(32768) })).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["GEMINI_API_KEY", "", "model_not_configured"],
    ["GEMINI_MODEL", "unknown-model", "unsupported_model"],
  ])(
    "returns a configuration error for %s before reserving an attempt",
    async (key, value, code) => {
      vi.stubEnv(key, value);
      const response = await post();
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: code });
      expect(readQuota).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("skips the reservation when the client has already disconnected", async () => {
    const request = new Request("http://localhost/api/v1/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({ message: "What did you build?" }),
      signal: AbortSignal.abort(),
    });
    expect((await POST(request)).status).toBe(408);
    expect(readQuota).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [12501, "13"],
    [1, "1"],
  ] as const)(
    "reports the remaining window for %i milliseconds",
    async (duration, retryAfter) => {
      const now = 1_800_000_000_000;
      vi.spyOn(Date, "now").mockReturnValue(now);
      stored = { total: 14, minuteCount: 10, resetAt: now + duration };
      const response = await post();
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe(retryAfter);
      expect(writeQuota).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("fails closed when the limiter is unreachable or absent in production", async () => {
    readQuota.mockRejectedValueOnce(new Error("private diagnostic"));
    expect((await post()).status).toBe(503);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NETLIFY_BLOBS_CONTEXT", undefined);
    expect((await post()).status).toBe(503);
    expect((await usage()).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows only one generation for the last available attempt across concurrent requests", async () => {
    stored = { total: 199, minuteCount: 0, resetAt: 0 };
    const responses = await Promise.all([post(), post()]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(await responses.find((r) => r.status === 429)!.json()).toMatchObject(
      { error: "budget_exhausted" },
    );
    expect(stored).toMatchObject({ total: 200, minuteCount: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("initializes once on a new store and preserves both concurrent reservations", async () => {
    stored = undefined;
    const responses = await Promise.all([post(), post()]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(stored).toMatchObject({ total: 2, minuteCount: 2 });
  });

  it("blocks generation when a new store cannot initialize the counters", async () => {
    stored = undefined;
    writeQuota.mockRejectedValueOnce(new Error("storage unavailable"));
    expect((await post()).status).toBe(503);
    expect(stored).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reserves up to ten concurrent questions in a new minute", async () => {
    const responses = await Promise.all(
      Array.from({ length: 11 }, () => post()),
    );
    expect(responses.filter((r) => r.status === 200)).toHaveLength(10);
    expect(responses.filter((r) => r.status === 429)).toHaveLength(1);
    expect(stored).toMatchObject({ total: 10, minuteCount: 10 });
  });

  it("keeps the total when the minute window resets", async () => {
    stored = { total: 32, minuteCount: 10, resetAt: Date.now() - 1 };
    expect(await (await usage()).json()).toMatchObject({
      total: { used: 32 },
      window: { used: 0 },
    });
    expect((await post()).status).toBe(200);
    expect(stored).toMatchObject({ total: 33, minuteCount: 1 });
  });

  it("returns 503 without contacting Gemini after a failed write or repeated conflicts", async () => {
    writeQuota.mockRejectedValueOnce(new Error("private diagnostic"));
    expect((await post()).status).toBe(503);
    expect(writeQuota).toHaveBeenCalledTimes(1);
    writeQuota.mockImplementation(
      async () => new Response(null, { status: 412 }),
    );
    const response = await post();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: "limiter_unavailable",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not repeat a reservation when storage committed it but the response is ambiguous", async () => {
    writeQuota.mockImplementationOnce(async (init) => {
      stored = JSON.parse(String(init?.body));
      return new Response(null, { status: 503 });
    });
    expect((await post()).status).toBe(503);
    expect(writeQuota).toHaveBeenCalledTimes(1);
    expect(stored).toMatchObject({ total: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shares reservations with usage across window resets and stops at the global budget", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NETLIFY_BLOBS_CONTEXT", undefined);
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 0, 1));
    const start = Date.now();
    expect(await (await usage()).json()).toMatchObject({
      total: { used: 0 },
      window: { resets_in_seconds: 0 },
    });
    const replies = await Promise.all(Array.from({ length: 11 }, () => post()));
    expect(replies.filter((r) => r.status === 200)).toHaveLength(10);
    expect(replies.filter((r) => r.status === 429)).toHaveLength(1);
    expect(await (await usage()).json()).toMatchObject({
      total: { used: 10, remaining: 190 },
      window: { used: 10, remaining: 0, resets_in_seconds: 60 },
    });
    now.mockReturnValue(start + 59_000);
    const limited = await post();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("1");
    now.mockReturnValue(start + 60_000);
    expect(await (await usage()).json()).toMatchObject({
      total: { used: 10 },
      window: { used: 0, remaining: 10, resets_in_seconds: 0 },
    });
    for (let window = 1; window < 20; window++) {
      now.mockReturnValue(start + window * 60_000);
      await Promise.all(Array.from({ length: 10 }, reserveChatCall));
    }
    now.mockReturnValue(start + 20 * 60_000);
    await expect(reserveChatCall()).rejects.toThrow("budget_exhausted");
    expect(await (await usage()).json()).toMatchObject({
      total: { used: 200, remaining: 0 },
      window: { used: 0 },
    });
  });

  it("rejects oversized model input before generation", async () => {
    tokenCount = 5001;
    expect((await post()).status).toBe(413);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ...known, fact_ids: ["invented"] },
    { ...known, fact_ids: [] },
    { ...known, answer: "private-output-marker" },
    { ...known, fact_ids: ["conference_build", "conference_build"] },
    { ...known, status: "insufficient_information" },
    { ...known, status: "unexpected" },
  ])("rejects invalid model output", async (bad) => {
    reply = bad;
    const response = await post();
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: "invalid_model_response",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    "person@example.invalid",
    "+48 000 000 000",
    "password=unit-test-only",
    "-----BEGIN PRIVATE KEY-----",
    "postgres://demo:fixture@host.invalid/demo",
    bearer,
    "fake-google-key",
    "fake-blob-token",
    blobContext,
  ])("restricts sensitive input before any external request", async (value) => {
    const response = await post({
      message: `Can you repeat this value from my note: ${value}?`,
    });
    const result = await response.json();
    expect(response.status).toBe(200);
    expect(result).toMatchObject({ status: "restricted", sources: [] });
    expect(JSON.stringify(result)).not.toContain(value);
    expect(readQuota).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends public context for a follow-up and discards private text from both historical roles", async () => {
    const previous = profile.facts.find(
      (fact) => fact.id === "conference_build",
    )!;
    const notes = [
      "Test Person, person@example.invalid",
      "synthetic-private-diagnostic",
    ];
    const history = [
      {
        role: "user",
        content: `What did you build in Next.js? Contact: ${notes[0]}`,
      },
      { role: "assistant", content: `${previous.en} ${notes[1]}` },
    ];
    reply = { ...known, fact_ids: ["conference_stages"] };
    const response = await post({
      message: "What could visitors do during the event and afterwards?",
      history,
    });
    const data = await response.json();
    expect(data).toMatchObject({ status: "answered", sources: ["cv_h2b"] });
    expect(data.answer).toContain("access to the recording");
    for (const [, init] of fetchMock.mock.calls) {
      const body = String(init?.body);
      expect(body).toContain("conference_build");
      for (const value of [
        ...notes,
        bearer,
        "fake-google-key",
        "fake-blob-token",
      ])
        expect(body).not.toContain(value);
      const request = JSON.parse(body);
      const input = JSON.parse(
        (request.generateContentRequest ?? request).contents[0].parts[0].text,
      );
      expect(input.history[1].fact_ids).toEqual(["conference_build"]);
    }
    for (const note of notes) expect(JSON.stringify(data)).not.toContain(note);
  });

  it("renders a fixed refusal for private third-party details, and rejects extra model text", async () => {
    reply = { language: "en", status: "restricted", fact_ids: [] };
    const message = "Could you share your colleague's private contact details?";
    expect(await (await post({ message })).json()).toMatchObject({
      status: "restricted",
      sources: [],
      answer: expect.stringContaining("confidential"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
    reply = { ...known, answer: "unapproved-third-party-note" };
    const response = await post();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "invalid_model_response",
      request_id: expect.any(String),
    });
  });

  it.each([
    "What did you build for non-technical users at Digital Gardens?",
    "What could client teams do with the data visualization tool?",
  ])("keeps professional questions available: %s", async (message) => {
    reply = { ...known, fact_ids: ["gardens_chart_export"] };
    const response = await post({ message });
    expect(await response.json()).toMatchObject({
      status: "answered",
      sources: ["candidate_data_tools"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("publishes only opted-in statements and drops private metadata", () => {
    const approved = {
      ...profile.facts[0],
      internalNote: "private-profile-marker",
    };
    const hidden = {
      ...profile.facts[1],
      visibility: "internal",
      en: "hidden-profile-marker",
    };
    const unclassified = { ...hidden, visibility: undefined };
    const facts = publishableFacts([approved, hidden, unclassified]);
    expect(facts).toEqual([
      {
        id: approved.id,
        source: approved.source,
        pl: approved.pl,
        en: approved.en,
      },
    ]);
    for (const en of ["person@example.invalid", "fake-google-key"]) {
      expect(() => publishableFacts([{ ...approved, en }])).toThrow(
        "Invalid publishable candidate fact",
      );
    }
  });

  it.each([
    [429, 503, "provider_quota_exceeded"],
    [503, 503, "provider_unavailable"],
    [504, 504, "provider_timeout"],
  ] as const)(
    "handles upstream HTTP %i without retries or leaking details",
    async (upstream, status, code) => {
      fetchMock
        .mockResolvedValueOnce(Response.json({ totalTokens: 200 }))
        .mockResolvedValueOnce(
          Response.json(
            { error: { message: "private diagnostic" } },
            { status: upstream },
          ),
        );
      const response = await post();
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        error: code,
        request_id: expect.any(String),
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
});

describe("quota and discovery endpoints", () => {
  it("requires a token before reading usage", async () => {
    const response = await usage("wrong");
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(readQuota).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads the current private blob without writing a reservation", async () => {
    const now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(now);
    stored = { total: 23, minuteCount: 3, resetAt: now + 12501 };
    const response = await usage();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      total: { limit: 200, used: 23, remaining: 177 },
      window: { limit: 10, used: 3, remaining: 7, resets_in_seconds: 13 },
      request_id: expect.any(String),
    });
    expect(readQuota).toHaveBeenCalledWith(
      quotaURL,
      expect.objectContaining({
        cache: "no-store",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(writeQuota).not.toHaveBeenCalled();
  });

  it("accepts an unused quota and reports an inactive window", async () => {
    stored = undefined;
    expect(await (await usage()).json()).toMatchObject({
      total: { remaining: 200 },
      window: { used: 0, remaining: 10, resets_in_seconds: 0 },
    });
    expect(writeQuota).not.toHaveBeenCalled();
  });

  it.each([
    { total: -1 },
    { total: 1, minuteCount: 2, resetAt: 42 },
    { total: 1, minuteCount: "1", resetAt: 42 },
  ])("rejects a corrupt quota file without resetting it", async (invalid) => {
    stored = invalid;
    const response = await usage();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: "limiter_unavailable",
    });
    expect((await post()).status).toBe(503);
    expect(writeQuota).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("publishes capabilities and the matching OpenAPI operations without fetching external data", async () => {
    const data = await getCapabilities().json();
    const schemas = spec.components.schemas;
    expect(data.statuses).toEqual(schemas.AnswerStatus.enum);
    expect(data.languages).toEqual(["pl", "en"]);
    expect(data.limits.message_characters).toBe(
      schemas.ChatRequest.properties.message.maxLength,
    );
    expect(data.limits.history_messages).toBe(
      schemas.ChatRequest.properties.history.maxItems,
    );
    expect(data.openapi_url).toBe("/openapi.json");
    expect(spec.paths["/api/v1/chat"].post.security).toEqual([
      { bearerAuth: [] },
    ]);
    expect(spec.paths["/api/v1/usage"].get.security).toEqual([
      { bearerAuth: [] },
    ]);
    expect(spec.paths["/api/v1/capabilities"].get.security).toEqual([]);
    expect(spec.paths["/api/v1/health"].get.security).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
