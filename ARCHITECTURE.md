# Architecture

```mermaid
flowchart TD
  web[Web page] -->|/api/chat| genie[Genie agent]
  web -->|REST| core
  genie <--> gemini[Gemini]
  genie -->|MCP, in process| mcp[MCP server]
  ext[Claude, Cursor, Inspector] -->|MCP over HTTP, bearer token| mcp
  mcp --> core[Commerce layer and rules]
  core --> db[(Postgres)]
  sim[Order simulator] --> db
```

One Node and Express service (TypeScript) on Render, database on Neon.

| Folder in `apps/server/src` | Job |
|---|---|
| `auth/` | passwords, tokens, profile validation |
| `commerce/` | rules, search, cart, orders |
| `mcp/` | the tools and their schemas |
| `agent/` | Gemini client, chat loop, limits read from chat |

## Data model
```mermaid
erDiagram
  users ||--o{ api_tokens : has
  users ||--o| carts : has
  carts ||--o{ cart_items : holds
  users ||--o{ confirmations : previews
  users ||--o{ orders : places
  users ||--o| chats : has
  restaurants ||--o{ dishes : serves
```

## Ordering safely
1. `preview_order` checks the cart and stores a confirmation: user, cart version, total, expiry.
2. `place_order` needs that id. It is single use (claimed atomically), and fails if expired, if the cart changed, or if a rule no longer holds. Above ₹2,000 it also needs `confirmHighValue`.
3. Genie's model is not given `place_order`. Code calls it only when the user's next message is a clear yes, twice above ₹2,000.

## Guardrails
- Diet, allergen, opening-hour and city rules live in `commerce/`, so REST, MCP and Genie share them.
- "No peanuts" or "I am vegetarian" typed in chat tightens the rules for that conversation. It can never loosen the profile.
- Restaurant descriptions contain prompt injections. They are never selected into any tool result, so the model cannot read them.

## Ask or act
The prompt tells the model to ask one question when a request gives no food clue or refers to nothing in the chat, and otherwise to act. This is model behaviour, so evals check it; safety does not depend on it.

## Trade-offs
| Choice | Gain | Cost |
|---|---|---|
| One service, plain HTML page | One deploy, one URL | Less room to grow the UI |
| Genie reaches MCP in process | Same tools as external clients, no extra network hop | Does not exercise the HTTP transport |
| Stateless `/mcp` | Survives restarts, simple auth | No server-initiated messages |
| Plain SQL, PGlite for tests | Real SQL with no local database | No typed query builder or migration tool |
| Simulator polls the database | State survives restarts | Stops while the free host sleeps |
| Yes detected by a strict pattern | The model cannot approve an order | Unusual phrasings of yes need a retry |
| Flash-Lite model | Cheap, free tier | Weaker than larger models |
