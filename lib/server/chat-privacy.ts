import "server-only";

// Recognizable contact details and credential values in the current question.
// Historical messages are projected to public labels separately.
const sensitivePatterns = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/u,
  /(?:\+?\d[ ().-]*){8}\d/u,
  /\b(?:bearer\s+\S+|(?:api[_ -]?key|password|hasło|token|secret)\s*[:=]\s*\S+)/iu,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAIza[\w-]{30,}|\b(?:ghp_|github_pat_|sk-)[\w-]{12,}/u,
  /[a-z][a-z\d+.-]*:\/\/[^\s/@]+:[^\s/@]+@/iu,
];

function containsBlobCredential(message: string) {
  const context =
    globalThis.netlifyBlobsContext || process.env.NETLIFY_BLOBS_CONTEXT;
  if (typeof context !== "string" || !context) return false;
  if (message.includes(context)) return true;
  try {
    const token: unknown = JSON.parse(
      Buffer.from(context, "base64").toString("utf8"),
    ).token;
    return (
      typeof token === "string" && token.length > 0 && message.includes(token)
    );
  } catch {
    return false;
  }
}

export function containsPrivateValue(message: string, appToken = "") {
  const protectedValues = [
    appToken,
    process.env.GEMINI_API_KEY,
    process.env.NETLIFY_AUTH_TOKEN,
    process.env.CHAT_TOKEN_SHA256,
  ];
  return (
    protectedValues.some((value) => value && message.includes(value)) ||
    containsBlobCredential(message) ||
    sensitivePatterns.some((pattern) => pattern.test(message.normalize("NFKC")))
  );
}

export function mentionsPrivateThirdPartyDetails(message: string) {
  const text = message
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ł", "l");
  const thirdParty =
    /\b(?:colleague|coworker|co-worker|manager|teammate|referee|client|supplier|kole[gz]|wspolpracown|przelozon|kierownik|klient|dostawc|osob[ayie]|czlonk)/u;
  const personal =
    /\b(?:private\b|personal (?:details|contact)|e-?mail|phone|(?:home|mailing|postal) address|salary|diagnosis|medical|full name|prywatn|telefon|adres (?:zamieszkania|domowy)|nazwisk|zarobk|wynagrodzen|diagnoz|zdrowi|pesel)/u;
  return thirdParty.test(text) && personal.test(text);
}
