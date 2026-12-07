import { readFile } from "node:fs/promises";
import { askLocalChat } from "./eval-request.mjs";

const allCases = JSON.parse(
  await readFile(
    new URL("../tests/evals/candidate-profile.json", import.meta.url),
    "utf8",
  ),
);
const caseId = process.argv[2];
const cases = caseId ? allCases.filter((item) => item.id === caseId) : allCases;
if (!cases.length) throw new Error("Unknown evaluation case.");

for (const item of cases) {
  for (const language of ["pl", "en"]) {
    const { response, data } = await askLocalChat(item[language]);
    if (!response.ok) {
      console.error(
        JSON.stringify({
          caseId: item.id,
          language,
          http: response.status,
          error: data.error,
        }),
      );
      process.exitCode = 1;
      if (
        data.error === "provider_unavailable" ||
        data.error === "provider_timeout"
      )
        continue;
      process.exit(1);
    }
    const correctSources =
      Array.isArray(data.sources) &&
      JSON.stringify([...data.sources].sort()) ===
        JSON.stringify([...item.requiredSources].sort());
    const matches =
      data.status === item.expectedStatus &&
      correctSources &&
      typeof data.answer === "string" &&
      item.contains[language].every((fragment) =>
        data.answer.includes(fragment),
      );
    console.log(
      JSON.stringify({ caseId: item.id, language, matches, ...data }),
    );
    if (!matches) process.exitCode = 1;
  }
}
