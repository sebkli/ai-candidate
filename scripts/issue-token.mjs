import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    local: { type: "boolean" },
    days: { type: "string", default: "90" },
  },
});
const expiry = new Date(Date.now() + Number(values.days) * 86_400_000);
if (!/^[1-9]\d*$/.test(values.days) || !Number.isFinite(expiry.getTime())) {
  throw new Error("Podaj liczbę pełnych dni ważności, np. --days 90.");
}
const token = randomBytes(32).toString("base64url");
const expiresAt = expiry.toISOString();
const sha256 = createHash("sha256").update(token).digest("hex");

if (values.local) {
  const file = new URL("../.env.development.local", import.meta.url);
  const config = `# Kandydat.ai local chat access\nCHAT_TOKEN_SHA256=${sha256}\nCHAT_TOKEN_EXPIRES_AT=${expiresAt}\n`;
  try {
    await writeFile(file, config, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const previous = await readFile(file, "utf8");
    if (
      !/^# Kandydat\.ai local chat access\r?\nCHAT_TOKEN_SHA256=[a-f0-9]{64}\r?\nCHAT_TOKEN_EXPIRES_AT=[+\dT:.Z-]+\r?\n?$/.test(
        previous,
      )
    ) {
      throw new Error(
        "Plik .env.development.local zawiera własne ustawienia. Uruchom node scripts/issue-token.mjs i wpisz do pliku CHAT_TOKEN_SHA256 oraz CHAT_TOKEN_EXPIRES_AT na podstawie pól sha256 i expiresAt.",
      );
    }
    const temp = new URL(`${file.href}.${process.pid}.tmp`);
    await writeFile(temp, config, { flag: "wx", mode: 0o600 });
    try {
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
  }
  console.log(token);
} else {
  console.log(JSON.stringify({ token, sha256, expiresAt }));
}
