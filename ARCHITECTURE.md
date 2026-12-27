# Architecture
```mermaid
flowchart LR
  C[React] -- REST --> A[Node API + WS hub x N]
  A -- WS --> C
  A --> M[(MongoDB)]
  A <-- pub/sub, rate limit, leader lock --> R[(Redis)]
  A --> L[LLM]
```
## Data
users(email unique, hash, role); balls(matchId+seq unique, innings, over, ball, runs, score snapshot, text);
predictions(matchId+userId+innings+over unique, bucket, points); chat(matchId, at).
## Decisions and trade-offs
- Reconnect: join the hub and queue live events, send Mongo backlog after `since`, then flush the queue without duplicates. The client reconnects if it sees a seq gap.
- Scoreboard is a snapshot on each ball, so it cannot drift from the feed.
- Grounding: the LLM only picks a question type; code computes every number. Commentary containing digits is discarded for a template.
- Predictions: `over` is 1-based. Only the next over is accepted, and only predictions created before its first ball score. "Next bucket" means adjacent.
- If the LLM is down, commentary uses templates and moderation falls back to a word list (weaker).
## At 100,000 fans
Likely first: per-instance socket fan-out and reconnect storms, each replaying from Mongo. Next: add instances behind a load balancer, cache recent balls in Redis, jitter reconnects, cap and page replay, and cache the leaderboard (every client refetches it after each over). Redis pub/sub does not persist messages; gap detection on the client covers losses.
