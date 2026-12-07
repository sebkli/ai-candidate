import "server-only";

export const chatLimits = {
  total_attempts: 200,
  attempts_per_window: 10,
  window_seconds: 60,
  message_characters: 2000,
  history_messages: 6,
  body_bytes: 32 * 1024,
  input_tokens: 5000,
  output_tokens: 600,
  provider_timeout_seconds: 30,
} as const;

export const chatStatuses = [
  "answered",
  "insufficient_information",
  "out_of_scope",
  "restricted",
] as const;
