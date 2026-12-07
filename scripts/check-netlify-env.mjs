import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";

// The Next.js adapter copies these files into its server function, even when Git ignores them.
const bundledFiles = [
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
];
const privateKeys = [
  "GEMINI_API_KEY",
  "CANDIDATE_CONTACT_EMAIL",
  "CHAT_ACCESS_TOKEN",
  "CHAT_TOKEN_SHA256",
  "NETLIFY_AUTH_TOKEN",
  "NETLIFY_BLOBS_CONTEXT",
];

for (const file of bundledFiles) {
  let contents;
  try {
    contents = await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }
  const settings = parseEnv(contents);
  if (privateKeys.some((key) => settings[key]?.trim())) {
    throw new Error(
      `Netlify bundles ${file}. Move development credentials to .env.development and configure production credentials in Netlify Functions.`,
    );
  }
}
