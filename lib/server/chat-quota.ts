import "server-only";
import { getStore } from "@netlify/blobs";
import { z } from "zod";
import { chatLimits } from "./chat-contract";
import { ChatError } from "./chat-input";

const pathname = "quota.json";
const countersSchema = z
  .strictObject({
    total: z.int().nonnegative(),
    minuteCount: z.int().nonnegative(),
    resetAt: z.int().nonnegative(),
  })
  .refine(
    (value) =>
      value.minuteCount <= value.total &&
      (value.minuteCount === 0 || value.resetAt > 0),
  );
type Counters = z.infer<typeof countersSchema>;
const empty: Counters = { total: 0, minuteCount: 0, resetAt: 0 };

function localCountersEnabled() {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.NETLIFY_DEV !== "true" &&
    !process.env.NETLIFY_BLOBS_CONTEXT &&
    !globalThis.netlifyBlobsContext
  );
}

// Both route bundles must see the same counter on a local development server.
const memory = globalThis as typeof globalThis & {
  candidateChatCounters?: Counters;
};

function nextReservation(current: Counters, now: number): Counters {
  if (current.total >= chatLimits.total_attempts)
    throw new ChatError(429, "budget_exhausted");
  const active = current.resetAt > now;
  if (active && current.minuteCount >= chatLimits.attempts_per_window) {
    throw new ChatError(
      429,
      "rate_limited",
      Math.ceil((current.resetAt - now) / 1000),
    );
  }
  return {
    total: current.total + 1,
    minuteCount: active ? current.minuteCount + 1 : 1,
    resetAt: active ? current.resetAt : now + chatLimits.window_seconds * 1000,
  };
}

async function persistedCounters(
  operation: "read" | "reserve",
): Promise<Counters> {
  try {
    const signal = AbortSignal.timeout(6000);
    const store = getStore({
      name: "candidate-chat",
      consistency: "strong",
      fetch: async (url, init) => {
        // Let the reservation loop retry confirmed conflicts only. A failed write may have reached storage.
        try {
          const response = await fetch(url, {
            ...init,
            signal,
            cache: "no-store",
          });
          if (response.status !== 429 && response.status < 500) return response;
          await response.body?.cancel();
        } catch {
          // A transport error has the same unknown outcome.
        }
        return Response.error();
      },
    });

    for (
      let attempt = 0;
      attempt <= chatLimits.attempts_per_window;
      attempt++
    ) {
      const entry = await store.getWithMetadata(pathname, { type: "json" });
      if (entry && !entry.etag) break;
      const current = entry ? countersSchema.parse(entry.data) : empty;
      if (operation === "read") return current;

      const updated = nextReservation(current, Date.now());
      const condition = entry
        ? { onlyIfMatch: entry.etag }
        : { onlyIfNew: true };
      const { modified } = await store.setJSON(pathname, updated, condition);
      if (modified) return updated;
    }
  } catch (error) {
    if (error instanceof ChatError) throw error;
  }
  throw new ChatError(503, "limiter_unavailable");
}

export async function reserveChatCall() {
  if (localCountersEnabled()) {
    memory.candidateChatCounters = nextReservation(
      memory.candidateChatCounters ?? empty,
      Date.now(),
    );
    return;
  }

  await persistedCounters("reserve");
}

export async function readChatUsage() {
  const current = localCountersEnabled()
    ? memory.candidateChatCounters
    : await persistedCounters("read");
  const { total, minuteCount, resetAt } = current ?? empty;
  const seconds = Math.max(0, Math.ceil((resetAt - Date.now()) / 1000));
  const minute = seconds > 0 ? minuteCount : 0;
  return {
    total: {
      limit: chatLimits.total_attempts,
      used: total,
      remaining: Math.max(0, chatLimits.total_attempts - total),
    },
    window: {
      limit: chatLimits.attempts_per_window,
      used: minute,
      remaining: Math.max(0, chatLimits.attempts_per_window - minute),
      resets_in_seconds: seconds,
    },
  };
}
