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
