# Krikbuzz Live

A real-time cricket match centre with AI, built around a simulated match that loops forever.

**Live demo:** https://krikbuzz-live-2vg0.onrender.com

## Features
- Live scoreboard and ball-by-ball feed over WebSockets, with replay after reconnecting
- Over predictions with a leaderboard
- Fan chat with a rate limit and moderation
- "Ask the match" by text or voice, answered from stored data
- AI commentary and innings summaries

## Tech stack
React, Node.js (Express, ws), MongoDB, Redis, Groq, Render

## Test login
| Role | Email | Password |
|---|---|---|
| Fan | fan@krikbuzz.test | watchcricket |

The admin account is created from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Local setup
Requires Node 20+ and Docker.

```bash
cp .env.example .env
docker compose up -d
npm install
npm run build
node --env-file=.env server/src/server.js
```

Open http://localhost:3000. Environment variables are listed in `.env.example`.

## Tests
```bash
npm test                                   # unit tests
BASE_URL=http://localhost:3000 npm test    # adds the contract test
node server/load.mjs                       # 50 client fan-out check
```

## Feature status
| Requirement | Status |
|---|---|
| M1 to M7 (mandatory) | Implemented |
| G1 Redis pub/sub | Implemented, not tested with 2 instances |
| G2 Innings summary | Implemented |
| Voice "Ask the match" | Implemented, browser support varies |
| Push notifications, offline PWA | Not built |

Verified: production build, unit tests and deployment on Render.

## Known limitations
- If the AI service is unavailable or rate limited, commentary uses templates and moderation uses a word list.
- "Ask the match" covers the current innings only.
- Free hosting can sleep or restart.

## AI usage log
| Tool | Used for |
|---|---|
| Claude | Initial app code, tests, documentation, upgrade script (innings summary, voice, batched replay) and deployment guidance |
| Groq (in the app) | Commentary, moderation, question classification, summary headline |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the diagram, data model and trade-offs.
