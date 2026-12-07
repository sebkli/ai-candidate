import { connection } from "next/server";
import { Suspense } from "react";
import { chatLimits } from "../lib/server/chat-contract";
import { configuredGeminiModel } from "../lib/server/gemini-model";
import Chat from "./chat/chat";

async function ModelNotice() {
  await connection();
  const model = configuredGeminiModel();
  return model ? `Do odpowiedzi używany jest model ${model.name}. ` : null;
}

export default function Home() {
  return (
    <Chat
      maxLength={chatLimits.message_characters}
      historyLimit={chatLimits.history_messages}
      modelNotice={
        <Suspense fallback={null}>
          <ModelNotice />
        </Suspense>
      }
    />
  );
}
