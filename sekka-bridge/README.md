# SEKKA AI Bridge

Remote MCP bridge for Claude Code to request a second opinion from the OpenAI API.

## Design

- Separate Worker: does not replace or modify the existing `sekka-worker`.
- Streamable HTTP MCP endpoint: `/mcp`.
- Bearer-token protection: `BRIDGE_TOKEN` is a Cloudflare secret, never committed to Git.
- OpenAI key is a Cloudflare secret: `OPENAI_API_KEY`.
- Default model: `gpt-6-luna` (low-cost model; change in `src/index.ts` only after checking current API pricing).
- `ask_gpt` limits prompt to 5,000 characters, context to 8,000 characters and output to 1,200 tokens.
- `bridge_info` reports safe, non-secret configuration.
- No D1 database, Durable Object, or paid Cloudflare add-on is required for this first version.
- OpenAI API usage is billed separately from a ChatGPT subscription. Set a small project budget/usage alert in the OpenAI Platform.

## Deploy (from this folder)

Requirements: Node.js 20+ and a Cloudflare account with Workers access.

```bash
npm install
npx wrangler login
npx wrangler secret put BRIDGE_TOKEN
npx wrangler secret put OPENAI_API_KEY
npm run type-check
npm run deploy
```

When prompted for `BRIDGE_TOKEN`, use a long random value (at least 32 random characters). Store it in a password manager. Do not paste it into GitHub, source files, or chat.

The deployment prints a URL similar to:

`https://sekka-ai-bridge.<your-subdomain>.workers.dev`

Health check:

`https://sekka-ai-bridge.<your-subdomain>.workers.dev/health`

MCP endpoint:

`https://sekka-ai-bridge.<your-subdomain>.workers.dev/mcp`

## Connect Claude Code

Replace the URL and token locally (do not commit this command or token):

```bash
claude mcp add --transport http sekka-ai-bridge https://sekka-ai-bridge.<your-subdomain>.workers.dev/mcp --header "Authorization: Bearer YOUR_BRIDGE_TOKEN"
claude mcp list
```

Then ask Claude Code to call `bridge_info`, followed by `ask_gpt` for a short review.

## Cost and safety

The bridge itself does not make an OpenAI request until Claude Code calls `ask_gpt`. Ordinary SEKKA work can continue in Claude Code without using the bridge. The API model and token limits are fixed in source to avoid accidental expensive requests. Configure a hard project budget/usage alert in the OpenAI Platform; an alert may not itself stop usage.

Never use this bridge to transmit API keys, passwords, customer records, vehicle-owner personal data, or other secrets. The bridge does not grant Claude Code access to GitHub or Cloudflare; those permissions remain managed by Claude Code and its own integrations.
