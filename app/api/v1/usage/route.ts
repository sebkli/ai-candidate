import { withChatAccess } from "../../../../lib/server/chat-access";
import { readChatUsage } from "../../../../lib/server/chat-quota";

export async function GET(request: Request) {
  return withChatAccess(request, readChatUsage);
}
