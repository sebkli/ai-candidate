import "server-only";
import { z } from "zod";
import { chatLimits } from "./chat-contract";

const message = z.string().trim().min(1).max(chatLimits.message_characters);
const chatRequest = z.strictObject({
  message,
  history: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: message,
      }),
    )
    .max(chatLimits.history_messages)
    .default([]),
});

export type ChatInput = z.infer<typeof chatRequest>;

export class ChatError extends Error {
  constructor(
    readonly status: number,
    code: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
  }
}

export async function readChatInput(request: Request): Promise<ChatInput> {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    throw new ChatError(415, "expected_json");
  }
  const maxBytes = chatLimits.body_bytes;
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new ChatError(413, "body_too_large");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ChatError(400, "invalid_request");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new ChatError(413, "body_too_large");
      }
      chunks.push(value);
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(chunks),
    );
    return chatRequest.parse(JSON.parse(text));
  } catch (error) {
    if (error instanceof ChatError) throw error;
    throw new ChatError(400, "invalid_request");
  } finally {
    reader.releaseLock();
  }
}
