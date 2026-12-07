import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { ChatError } from "./chat-input";

function authorizeChat(authorization: string | null) {
  const bearer = /^Bearer ([^\s]+)$/i.exec(authorization ?? "");
  if (!bearer) throw new ChatError(401, "unauthorized");
  const hash = process.env.CHAT_TOKEN_SHA256 ?? "";
  const expires = Date.parse(process.env.CHAT_TOKEN_EXPIRES_AT ?? "");
  if (!/^[a-f0-9]{64}$/i.test(hash) || !Number.isFinite(expires)) {
    throw new ChatError(503, "access_not_configured");
  }
  const supplied = createHash("sha256").update(bearer[1]).digest();
  if (
    !timingSafeEqual(supplied, Buffer.from(hash, "hex")) ||
    Date.now() >= expires
  ) {
    throw new ChatError(401, "unauthorized");
  }
  return bearer[1];
}

export async function withChatAccess(
  request: Request,
  action: (token: string) => Promise<object>,
) {
  const authorization = request.headers.get("authorization");
  const request_id = crypto.randomUUID();
  const headers = new Headers({ "Cache-Control": "no-store" });
  try {
    const token = authorizeChat(authorization);
    return Response.json({ ...(await action(token)), request_id }, { headers });
  } catch (error) {
    const known = error instanceof ChatError;
    const status = known ? error.status : 500;
    if (status === 401) headers.set("WWW-Authenticate", "Bearer");
    if (known && error.retryAfterSeconds !== undefined)
      headers.set("Retry-After", String(error.retryAfterSeconds));
    return Response.json(
      { error: known ? error.message : "internal_error", request_id },
      { status, headers },
    );
  }
}
