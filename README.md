# Krikbuzz Live
## Setup (Node 20+)
    cp .env.example .env      # fill in values
    docker compose up -d
    npm install && npm run build
    set -a; . ./.env; set +a; npm start
Tests: `npm test` (add `BASE_URL=http://localhost:3000` for the contract test).
Deploy: any Node host with WebSocket support; build `npm install && npm run build`, start `npm start`.

## Test logins
Admin: ADMIN_EMAIL / ADMIN_PASSWORD from the environment. Fan: fan@krikbuzz.test / watchcricket (created at startup).

## Feature status
Built, not yet verified end to end: M1-M7, G1 (Redis pub/sub).
Added, not yet verified: G2 innings summary, voice "Ask the match".
Not built: push, PWA.

## AI usage log
- Claude: generated the initial server, client, tests and docs. Record your own testing and changes here.

## Live demo
https://krikbuzz-live-2vg0.onrender.com
