import "server-only";
import { franc } from "franc-min";
import { z } from "zod";
import { chatStatuses } from "./chat-contract";
import { ChatError, type ChatInput } from "./chat-input";
import { containsPrivateValue } from "./chat-privacy";
import profile from "./knowledge/candidate-profile.json";

type Language = "pl" | "en";
const notices = {
  insufficient_information: {
    pl: "W moim profilu brakuje informacji potrzebnej do odpowiedzi na to pytanie.",
    en: "My profile does not contain enough information to answer that question.",
  },
  restricted: {
    pl: "Mogę mówić o własnym doświadczeniu zawodowym. Zachowuję poufność danych innych osób i informacji prywatnych.",
    en: "I can discuss my own professional experience. I keep other people's details and private information confidential.",
  },
  out_of_scope: {
    pl: "Mogę odpowiedzieć na pytania rekrutacyjne o moje doświadczenie, projekty i umiejętności.",
    en: "I can answer recruitment questions about my experience, projects and skills.",
  },
};

const publicFact = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  source: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  pl: z.string().trim().min(1),
  en: z.string().trim().min(1),
});

export function publishableFacts(
  entries: ReadonlyArray<{ visibility?: string; [key: string]: unknown }>,
) {
  const facts = entries
    .filter((entry) => entry.visibility === "candidate_public")
    .map((entry) => {
      const checked = publicFact.safeParse(entry);
      if (
        !checked.success ||
        Object.values(checked.data).some((value) => containsPrivateValue(value))
      ) {
        throw new Error("Invalid publishable candidate fact");
      }
      return checked.data;
    });
  if (
    !facts.length ||
    new Set(facts.map((fact) => fact.id)).size !== facts.length
  ) {
    throw new Error("Invalid candidate fact catalog");
  }
  return facts;
}

const published = publishableFacts(profile.facts);
const byId = new Map(published.map((fact) => [fact.id, fact]));
// Only these public fields are visible to the model, even if a future profile adds notes.
export const candidateFacts = published.map(({ id, en }) => ({ id, text: en }));
export const selectionSchema = z.strictObject({
  status: z.enum(chatStatuses),
  language: z.enum(["pl", "en"]),
  fact_ids: z.array(z.enum(candidateFacts.map((fact) => fact.id))),
});

export function questionLanguage(message: string): Language | undefined {
  const detected = franc(message);
  if (detected === "pol") return "pl";
  if (detected === "eng") return "en";
  if (
    /[ąćęłńóśźż]/iu.test(message) &&
    franc(message, { only: ["pol", "eng"] }) === "pol"
  )
    return "pl";
}

export function privateAnswer(message: string) {
  const language =
    franc(message, { only: ["pol", "eng"], minLength: 3 }) === "eng"
      ? "en"
      : "pl";
  return {
    answer: notices.restricted[language],
    status: "restricted" as const,
    sources: [],
  };
}

export function renderSelection(data: unknown, detected?: Language) {
  const parsed = selectionSchema.safeParse(data);
  if (!parsed.success) throw new ChatError(502, "invalid_model_response");
  const { status, fact_ids } = parsed.data;
  const language = detected ?? parsed.data.language;
  if (
    (status === "answered") !== fact_ids.length > 0 ||
    new Set(fact_ids).size !== fact_ids.length
  ) {
    throw new ChatError(502, "invalid_model_response");
  }
  if (status !== "answered")
    return { answer: notices[status][language], status, sources: [] };
  const facts = fact_ids.map((id) => byId.get(id)!);
  const email = facts.some((fact) => fact.id === "recruitment_email")
    ? z.email().safeParse(process.env.CANDIDATE_CONTACT_EMAIL?.trim()).data
    : undefined;
  const available = facts.filter(
    (fact) => fact.id !== "recruitment_email" || email,
  );
  if (!available.length) {
    return {
      answer: notices.insufficient_information[language],
      status: "insufficient_information" as const,
      sources: [],
    };
  }
  return {
    answer: available
      .map((fact) =>
        fact.id === "recruitment_email"
          ? `${fact[language]} ${email}.`
          : fact[language],
      )
      .join(" "),
    status,
    sources: [...new Set(available.map((fact) => fact.source))],
  };
}

const topicNames = [
  "JavaScript",
  "TypeScript",
  "React",
  "React Native",
  "Next.js",
  "Vue",
  "AEM",
  "Adobe Experience Manager",
  "Angular",
  "Node.js",
  "Express",
  "Python",
  "Django",
  "Flask",
  "PHP",
  "Laravel",
  "A/B",
  "API",
];

export function conversationContext(history: ChatInput["history"]) {
  // Only public identifiers and topic labels cross the provider boundary.
  return history.map(({ role, content }) => {
    const fact_ids =
      role === "assistant"
        ? published
            .filter(
              (fact) => content.includes(fact.pl) || content.includes(fact.en),
            )
            .map((fact) => fact.id)
        : [];
    const lower = content.toLowerCase();
    const topics = topicNames.filter((topic) =>
      lower.includes(topic.toLowerCase()),
    );
    const notice =
      role === "assistant" &&
      Object.entries(notices).find(
        ([, text]) => content === text.pl || content === text.en,
      );
    return { role, topics, fact_ids, ...(notice && { status: notice[0] }) };
  });
}
