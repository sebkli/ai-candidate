# Candidate AI Agent

A bilingual chat application for exploring a candidate's experience, projects, and skills. Gemini selects relevant facts from the candidate profile, and the server returns an answer in English or Polish with its sources.

## Stack

Next.js App Router, React, TypeScript, Tailwind CSS, and Google Gemini. Netlify Blobs stores shared request counters in production. Local development uses in-memory counters.

## Run locally

1. Install Node.js 24 and run `npm ci`.
2. Create `.env.development` in the project root and set `GEMINI_API_KEY` to your Gemini API key. Optionally set `CANDIDATE_CONTACT_EMAIL` to enable email contact answers.
3. Run `npm run token:local` and copy the access token printed in the terminal. It is valid for 90 days by default.
4. Run `npm run dev` and open [the local chat](http://127.0.0.1:3000).

## Use the chat

Select **Token dostępu**, paste the access token, and select **Połącz z czatem**. Ask a question in English or Polish, or choose a suggested question. The current conversation and token stay in the tab's memory until you refresh.

## Use the REST API

In Bash, set `CHAT_ACCESS_TOKEN` to the same token you used in the browser. Send a question to the local server:

```bash
curl -sS http://127.0.0.1:3000/api/v1/chat \
  -H "Authorization: Bearer $CHAT_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"message":"Which technologies do you work with?"}'
```

The response contains `answer`, `status`, `sources`, and `request_id`. For follow-up questions, include up to six previous messages in `history`, each with a `role` (`user` or `assistant`) and `content`. See the [OpenAPI specification](public/openapi.json) for all endpoints.
