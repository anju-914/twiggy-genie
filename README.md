# Twiggy Genie

Food ordering for AI assistants: a commerce API, an MCP server and a web agent (Genie) that uses the same MCP tools.

- Live app: https://twiggy-genie-k5zz.onrender.com
- MCP endpoint: https://twiggy-genie-k5zz.onrender.com/mcp
- Design: [ARCHITECTURE.md](ARCHITECTURE.md)

Restaurants follow their opening hours in IST (mostly 10:00–23:00, some 18:00–02:00). Outside them, searches return little or nothing.

## Test logins
Password `twiggy-demo-123`.

| Email | Profile |
|---|---|
| `veg@twiggy.demo` | veg, peanut allergy, Bengaluru, ₹500 |
| `jain@twiggy.demo` | Jain, Pune, ₹600 |

## Get an MCP test token
    curl -X POST https://twiggy-genie-k5zz.onrender.com/api/eval/token -H "content-type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

Each call creates a new user. Send the token as `Authorization: Bearer <token>`. It lasts 30 days.

In MCP Inspector (`npx @modelcontextprotocol/inspector`) choose Streamable HTTP, enter the MCP endpoint and add that header.

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, plus `update_cart_item` and `order_history`.

## Run locally
Needs Node 22+.

    npm install
    npm test
    npm run dev      # http://localhost:4000

Variables are listed in `.env.example`; export them in your shell. Without `DATABASE_URL` an in-process Postgres (PGlite) is used. Chat needs `GEMINI_API_KEY`.

## Feature status
| Item | Status |
|---|---|
| M1 Auth and profile | Done |
| M2 Commerce API and order simulator | Done |
| M3 MCP server | Done, checked with MCP Inspector |
| M4 Genie agent | Done |
| M5 Guardrails in code | Done |
| M6 Evals | Done, all 40 sample intents |
| G1 Streaming and tool trace | Done |
| G2 Preference memory | Done ("my usual" reads past orders); not covered by the evals |
| G3 Live order tracking | Done (server-sent events) |
| Bonus | Voice ordering in the web chat (browser speech API); Hinglish input and replies work in manual use but are not scored |

## Evals
    EVAL_URL=https://twiggy-genie-k5zz.onrender.com npm run eval

Latest run on the live server, 25 Dec 2026, intents 1–40 ([full report](evals/results.md)):

| Metric | Value |
|---|---|
| Task success | 40/40 |
| of which: correctly said the dish is not available | 4 |
| Constraint violations | 0 |
| Average tool calls | 2.8 |
| Average latency per intent | 6.4 s |
| Average model cost per intent (at list price) | $0.0020 |

An earlier run of intents 1–30 scored 27/30. All three failures were in the checker, not the agent: it expected a cart where the data has no matching dish. The checker now passes that only when the dataset confirms nothing is available. The agent was not changed between the two runs.

The checks cover safety, confirmation and behaviour. They do not judge whether the dish matches the craving.

## Assumptions
- A user's location is the centre of the restaurants in their city. Delivery speed is 25 km/h; there is no delivery fee.
- A confirmation id lasts 5 minutes. Orders can be cancelled while PLACED or ACCEPTED.
- Unknown allergens and cities are rejected rather than ignored.

## Known limits

- For external MCP clients the server cannot verify that the user said yes; it only enforces the confirmation id (and, above ₹2,000, the `confirmHighValue` flag).
- Rate limits are kept in memory, so they reset on restart.
- The free hosting tier can be slow on the first request after idling.

## AI usage log
| Tool | Used for |
|---|---|
| Claude (chat) | Analysis of the brief, design, writing the code, tests, eval script and these documents, and debugging help |
| Gemini 3.5 Flash-Lite | The model inside Genie |

My part: repository and hosting setup (GitHub, Neon, Render, UptimeRobot), API key, manual testing in MCP Inspector and the web app, and running the evals.

## Voice ordering
Tap the mic in the chat, speak (English or Hinglish), and Genie reads its reply aloud. Uses the browser's Web Speech API, so it needs a browser that supports it (such as Chrome) and mic permission.

## Hinglish and time-of-day ideas
The order preview, high-value check and confirmation follow the user's language (English or Hinglish). The chat also offers one-tap meal ideas based on the time in India.
