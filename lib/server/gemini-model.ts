import "server-only";

const models = [
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite" },
] as const;

export function configuredGeminiModel() {
  const id = process.env.GEMINI_MODEL ?? models[0].id;
  return models.find((model) => model.id === id);
}
