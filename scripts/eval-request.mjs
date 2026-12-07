import { setTimeout as wait } from "node:timers/promises";

const port = Number(process.env.CHAT_EVAL_PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid local CHAT_EVAL_PORT.");
const endpoint = `http://127.0.0.1:${port}/api/v1/chat`;
const token = process.env.CHAT_ACCESS_TOKEN;
if (!token)
  throw new Error(
    "Set CHAT_ACCESS_TOKEN to the local application's bearer token.",
  );

export async function askLocalChat(message, history = []) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message, history }),
      signal: AbortSignal.timeout(45_000),
      redirect: "error",
    });
    const data = await response.json();
    const seconds = Number(response.headers.get("Retry-After"));
    if (
      attempt === 0 &&
      response.status === 429 &&
      data.error === "rate_limited" &&
      Number.isInteger(seconds) &&
      seconds > 0 &&
      seconds <= 60
    ) {
      await wait(seconds * 1000);
      continue;
    }
    return { response, data };
  }
}
