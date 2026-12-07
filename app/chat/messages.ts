type Reply = { answer: string; sources: string[] };
type Message = { role: "user" | "assistant"; content: string };
export type Turn = {
  id: number;
  message: string;
  history: Message[];
  reply?: Reply;
  issue?: Issue;
};
type Issue = { text: string; action?: "retry" | "login" };

export function historyFor(
  turns: Turn[],
  limit: number,
  maxLength: number,
): Message[] {
  return turns
    .filter((turn) => turn.reply)
    .slice(-Math.floor(limit / 2))
    .flatMap((turn) => [
      { role: "user" as const, content: turn.message },
      {
        role: "assistant" as const,
        content: turn.reply!.answer.slice(0, maxLength),
      },
    ]);
}

export function chatIssue(status: number, code: string): Issue {
  if (status === 401)
    return {
      text: "Token wygasł lub stracił ważność. Podaj nowy, aby kontynuować rozmowę.",
      action: "login",
    };
  switch (code) {
    case "limiter_unavailable":
      return {
        text: "Nie udało się sprawdzić limitu pytań. Spróbuj ponownie.",
        action: "retry",
      };
    case "provider_unavailable":
      return { text: "Gemini jest chwilowo niedostępny.", action: "retry" };
    case "provider_timeout":
      return { text: "Odpowiedź nie dotarła na czas.", action: "retry" };
    case "provider_quota_exceeded":
      return { text: "Limit Gemini został wyczerpany. Wróć później." };
    case "rate_limited":
      return { text: "Osiągnięto minutowy limit pytań.", action: "retry" };
    case "budget_exhausted":
      return {
        text: "Wyczerpano pulę pytań. Aby uzyskać dalszy dostęp, skontaktuj się z administratorem.",
      };
    case "input_token_limit":
    case "body_too_large":
      return {
        text: "Pytanie z historią jest za długie. Skróć pytanie lub zacznij nową rozmowę.",
      };
    case "invalid_request":
      return { text: "Sprawdź treść i długość pytania." };
    default:
      return {
        text: "Nie udało się uzyskać odpowiedzi. Spróbuj ponownie. Jeśli problem się powtórzy, skontaktuj się z administratorem.",
      };
  }
}

export const sourceNames: Record<string, string> = {
  profile_summary: "Profil zawodowy",
  cv_contact: "CV · Kontakt rekrutacyjny",
  cv_ttms: "CV · TTMS / Roche",
  cv_h2b: "CV · H2B Group",
  cv_digital_gardens: "CV · Digital Gardens",
  candidate_data_tools: "Relacja kandydata · Narzędzie do wykresów",
  candidate_motivation: "Relacja kandydata · Motywacja do roli FDE",
  cv_grid_dynamics: "CV · Grid Dynamics",
  cv_skills: "CV · Umiejętności",
  cv_languages: "CV · Języki",
  cv_education: "CV · Wykształcenie",
};
