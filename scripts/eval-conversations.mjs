import { readFile } from "node:fs/promises";
import { askLocalChat } from "./eval-request.mjs";

const fixtures = JSON.parse(
  await readFile(
    new URL("../tests/evals/conversations.json", import.meta.url),
    "utf8",
  ),
);
const selected = fixtures.filter(
  (item) => !process.argv[2] || item.id === process.argv[2],
);
if (!selected.length) throw new Error("Unknown conversation.");

for (const { id, turns } of selected) {
  const history = [];
  for (const [index, turn] of turns.entries()) {
    const { response, data } = await askLocalChat(
      turn.message,
      history.slice(-6),
    );
    if (!response.ok) {
      console.error(
        JSON.stringify({
          id,
          turn: index + 1,
          http: response.status,
          error: data.error,
        }),
      );
      process.exitCode = 1;
      break;
    }
    const matches =
      data.status === turn.status &&
      Array.isArray(data.sources) &&
      JSON.stringify([...data.sources].sort()) ===
        JSON.stringify([...turn.sources].sort()) &&
      typeof data.answer === "string" &&
      turn.contains.every((fragment) => data.answer.includes(fragment));
    // Print verdicts only. Feed the actual reply, never the expected reply, to the next turn.
    console.log(
      JSON.stringify({
        id,
        turn: index + 1,
        matches,
        status: data.status,
        sources: data.sources,
      }),
    );
    if (!matches) process.exitCode = 1;
    history.push(
      { role: "user", content: turn.message },
      { role: "assistant", content: data.answer },
    );
  }
}
