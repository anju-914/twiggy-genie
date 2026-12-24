# Twiggy Genie

## Run
Needs Node 22+.

    npm install
    npm test
    npm run dev      # API on http://localhost:4000

Without `DATABASE_URL` an in-process Postgres (PGlite) is used and seeded on start.

## Get a test token

    curl -X POST http://localhost:4000/api/eval/token -H "content-type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

Use the returned `token` as `Authorization: Bearer <token>`. Tokens last 30 days.

## Assumptions
- A user's location is the centre of the restaurants in their city.
- Unknown allergens and cities are rejected rather than ignored.

## MCP server
Endpoint: `POST /mcp` (Streamable HTTP, stateless) with the header `Authorization: Bearer <token>`.

Try it with MCP Inspector:

    npx @modelcontextprotocol/inspector

Choose "Streamable HTTP", enter `http://localhost:4000/mcp` and add the Authorization header.

Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order, and update_cart_item for quantity changes.

## Genie chat
Set `GEMINI_API_KEY` (see `.env.example`), then `POST /api/chat` with `{"message": "..."}` and a bearer token. The reply is a stream of server-sent events: tool calls, text, cart and stats. `POST /api/chat/reset` starts over.

The model is not given `place_order`. The server places an order only when the user's own next message is a clear yes (twice above ₹2,000).

## Web app
Open `/`. Test logins (password `twiggy-demo-123`):
- `veg@twiggy.demo`: veg, peanut allergy, Bengaluru, budget ₹500
- `jain@twiggy.demo`: Jain, Pune, budget ₹600

## Evals
    EVAL_URL=https://twiggy-genie-k5zz.onrender.com npm run eval

Runs 30 sample intents (`EVAL_COUNT` to change) and writes `evals/results.md`.
