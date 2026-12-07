import { chatLimits, chatStatuses } from "../../../../lib/server/chat-contract";

export function GET() {
  return Response.json({
    api_version: "v1",
    description:
      "Recruitment questions about Sebastian Kliś, his experience, projects, skills and limitations.",
    languages: ["pl", "en"],
    statuses: chatStatuses,
    limits: chatLimits,
    openapi_url: "/openapi.json",
  });
}
