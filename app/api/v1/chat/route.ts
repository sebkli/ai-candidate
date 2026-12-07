import { withChatAccess } from "../../../../lib/server/chat-access";
import { readChatInput } from "../../../../lib/server/chat-input";
import { answerCandidate } from "../../../../lib/server/gemini";
import { privateAnswer } from "../../../../lib/server/candidate-answers";
import {
  containsPrivateValue,
  mentionsPrivateThirdPartyDetails,
} from "../../../../lib/server/chat-privacy";

export async function POST(request: Request) {
  return withChatAccess(request, async (token) => {
    const input = await readChatInput(request);
    if (
      containsPrivateValue(input.message, token) ||
      mentionsPrivateThirdPartyDetails(input.message)
    ) {
      return privateAnswer(input.message);
    }
    return answerCandidate(input, request.signal);
  });
}
