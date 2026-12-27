import express from 'express';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { MongoClient, ObjectId } from 'mongodb';
import { createClient } from 'redis';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import * as L from './logic.js';
import * as AI from './ai.js';
import { fileURLToPath } from 'node:url';

const { MONGO_URL, REDIS_URL, JWT_SECRET, PORT = 3000 } = process.env;
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');
const mongo = await new MongoClient(MONGO_URL).connect();
const db = mongo.db();
const [users, balls, preds, chat] = ['users','balls','predictions','chat'].map(n => db.collection(n));
await users.createIndex({ email: 1 }, { unique: true });
await balls.createIndex({ matchId: 1, seq: 1 }, { unique: true });
await preds.createIndex({ matchId: 1, userId: 1, innings: 1, over: 1 }, { unique: true });
await chat.createIndex({ matchId: 1, at: -1 });
const redis = createClient({ url: REDIS_URL }); redis.on('error', console.error); await redis.connect();
const sub = redis.duplicate(); sub.on('error', console.error); await sub.connect();

const MATCHES = [{ id: 'demo', teams: ['Hyderabad Hawks', 'Mumbai Mariners'], status: 'live' }];
const summaries = db.collection('summaries');
const clean = ({ _id, ...x }) => x;
const lastBall = matchId => balls.findOne({ matchId }, { sort: { seq: -1 } });
const publish = msg => redis.publish('events', JSON.stringify(msg));

async function step(matchId) {
  const prev = await lastBall(matchId);
  const ball = { ...L.nextBall(prev), matchId, seq: (prev?.seq ?? 0) + 1, at: Date.now(), type: 'ball' };
  ball.text = L.template(ball);
  try { await balls.insertOne(ball); } catch (e) { if (e.code === 11000) return; throw e; }
  await publish(clean(ball));
  const done = L.inningsOver(ball.score) || (!ball.wide && ball.score.legal % 6 === 0);
  if (done) await scoreOver(ball);
  if (L.inningsOver(ball.score)) summarise(ball).catch(console.error);
  AI.commentary(ball).then(async text => {   // never awaited: the feed does not wait for AI
    await balls.updateOne({ matchId, seq: ball.seq }, { $set: { text } });
    await publish({ type: 'commentary', matchId, seq: ball.seq, text });
  }).catch(console.error);
}

async function summarise({ matchId, innings }) {
  const list = await balls.find({ matchId, innings }).sort({ seq: 1 }).toArray();
  const highlights = ['score', 'top_scorer', 'top_bowler'].map(i => L.answer(i, list));
  const doc = { type: 'summary', matchId, innings, highlights, headline: await AI.headline(highlights) };
  await summaries.insertOne({ ...doc });
  await publish(doc);
}

async function scoreOver({ matchId, innings, over }) {
  const list = await balls.find({ matchId, innings, over }).sort({ seq: 1 }).toArray();
  const actual = L.bucketOf(list.reduce((t, b) => t + b.runs, 0));
  for (const pick of L.BUCKETS) await preds.updateMany(
    { matchId, innings, over, bucket: pick, createdAt: { $lt: list[0].at } },
    { $set: { points: L.points(pick, actual), actual } });
  await publish({ type: 'leaderboard', matchId });
}

const app = express(); app.use(express.json({ limit: '10kb' }));
const fail = (res, code, error) => res.status(code).json({ error });
const session = u => ({ token: jwt.sign({ id: String(u._id) }, JWT_SECRET, { expiresIn: '7d' }),
  user: { id: String(u._id), email: u.email, name: u.name, role: u.role } });
const auth = async (req, res, next) => {
  let id;
  try { id = jwt.verify(req.headers.authorization?.replace(/^Bearer /, ''), JWT_SECRET).id; }
  catch { return fail(res, 401, 'Log in to continue'); }
  req.user = await users.findOne({ _id: new ObjectId(id) });
  req.user ? next() : fail(res, 401, 'Log in to continue');
};
const match = (req, res, next) => MATCHES.some(m => m.id === req.params.id) ? next() : fail(res, 404, 'Match not found');

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.post('/api/auth/signup', async (req, res) => {
  const { email, password, name } = req.body ?? {};
  if (![email, password, name].every(x => typeof x === 'string' && x.trim()) || !email.includes('@') || password.length < 6)
    return fail(res, 400, 'Name, valid email and a password of 6+ characters are required');
  const u = { email: email.toLowerCase(), name: name.slice(0, 40), role: 'fan', hash: await bcrypt.hash(password, 10) };
  try { await users.insertOne(u); } catch (e) { if (e.code === 11000) return fail(res, 409, 'Email already registered'); throw e; }
  res.status(201).json(session(u));
});
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body ?? {};
  const u = typeof email === 'string' && await users.findOne({ email: email.toLowerCase() });
  if (!u || typeof password !== 'string' || !await bcrypt.compare(password, u.hash)) return fail(res, 401, 'Wrong email or password');
  res.json(session(u));
});

app.get('/api/matches', (req, res) => res.json({ matches: MATCHES }));
app.get('/api/matches/:id/balls', match, async (req, res) => {
  res.type('json').write('{"balls":[');
  let sep = '';
  for await (const b of balls.find({ matchId: req.params.id, seq: { $gt: Number(req.query.since) || 0 } }).sort({ seq: 1 })) {
    if (res.destroyed) return;
    if (!res.write(sep + JSON.stringify(clean(b)))) await new Promise(r => { res.once('drain', r); res.once('close', r); });
    sep = ',';
  }
  res.end(']}');
});
app.get('/api/matches/:id/summary', match, async (req, res) => {
  const doc = await summaries.findOne({ matchId: req.params.id }, { sort: { innings: -1 } });
  res.json({ summary: doc && clean(doc) });
});
app.post('/api/matches/:id/predictions', match, auth, async (req, res) => {
  const { innings, over, bucket } = req.body ?? {};
  if (!L.BUCKETS.includes(bucket)) return fail(res, 400, 'Bucket must be 0-5, 6-10 or 11+');
  const open = L.nextOver(await lastBall(req.params.id));
  if (innings !== open.innings || over !== open.over) return res.status(409).json({ error: 'That over is not open', open });
  try { await preds.insertOne({ matchId: req.params.id, userId: req.user._id, name: req.user.name, innings, over, bucket, createdAt: Date.now(), points: 0 }); }
  catch (e) { if (e.code === 11000) return fail(res, 409, 'You already predicted this over'); throw e; }
  res.status(201).json({ innings, over, bucket });
});
app.get('/api/matches/:id/leaderboard', match, async (req, res) => {
  const rows = await preds.aggregate([{ $match: { matchId: req.params.id } },
    { $group: { _id: '$userId', name: { $first: '$name' }, points: { $sum: '$points' } } },
    { $sort: { points: -1, name: 1 } }, { $limit: 20 }]).toArray();
  res.json({ leaderboard: rows.map(r => ({ userId: r._id, name: r.name, points: r.points })) });
});

async function limited(userId) {
  const key = `rate:${userId}`, now = Date.now(), member = randomUUID();
  const out = await redis.multi().zRemRangeByScore(key, 0, now - 10000)
    .zAdd(key, { score: now, value: member }).zCard(key).pExpire(key, 10000).exec();
  if (out[2] <= 5) return false;
  await redis.zRem(key, member); return true;
}
app.get('/api/matches/:id/chat', match, async (req, res) => {
  const list = await chat.find({ matchId: req.params.id }).sort({ at: -1 }).limit(50).toArray();
  res.json({ messages: list.reverse().map(clean) });
});
app.post('/api/matches/:id/chat', match, auth, async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 300) return fail(res, 400, 'Message must be 1 to 300 characters');
  if (await limited(req.user._id)) return fail(res, 429, 'Slow down: 5 messages per 10 seconds');
  if (await AI.isAbusive(text)) return fail(res, 422, 'Message blocked as abusive');
  const msg = { type: 'chat', matchId: req.params.id, id: randomUUID(), name: req.user.name, text, at: Date.now() };
  await chat.insertOne({ ...msg }); await publish(msg);
  res.status(201).json(msg);
});
app.post('/api/matches/:id/ask', match, auth, async (req, res) => {
  const q = req.body?.question;
  if (typeof q !== 'string' || !q.trim() || q.length > 200) return fail(res, 400, 'Ask a question of up to 200 characters');
  const last = await lastBall(req.params.id);
  const list = last ? await balls.find({ matchId: req.params.id, innings: last.innings }).sort({ seq: 1 }).toArray() : [];
  const { intent, player } = await AI.classify(q, [...new Set(list.map(b => b.batter))]);
  res.json({ answer: L.answer(intent, list, player) });
});
app.post('/api/matches/:id/simulate', match, auth, async (req, res) => {
  if (req.user.role !== 'admin') return fail(res, 403, 'Admin only');
  await step(req.params.id); res.json({ ok: true });
});
app.use(express.static(fileURLToPath(new URL('../../client/dist', import.meta.url))));
app.use((err, req, res, next) => { console.error(err); fail(res, err.status ?? 500, 'Request failed'); });

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
const send = (ws, m) => {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > 1e6) return ws.terminate();   // drop slow clients; they replay
  ws.send(typeof m === 'string' ? m : JSON.stringify(m));
};
wss.on('connection', async (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  ws.matchId = q.get('matchId'); ws.queue = []; ws.alive = true;
  ws.on('pong', () => ws.alive = true); ws.on('error', console.error);
  try {
    // Joined first, so live events queue while the backlog loads: no gap.
    const since = q.has('since') ? Number(q.get('since')) || 0 : Math.max(0, ((await lastBall(ws.matchId))?.seq ?? 0) - 30);
    let sent = since;
    for await (const b of balls.find({ matchId: ws.matchId, seq: { $gt: since } }).sort({ seq: 1 })) {
      if (ws.readyState !== 1) return;
      await new Promise(r => ws.send(JSON.stringify(clean(b)), r)); sent = b.seq;
    }
    for (const m of ws.queue) if (m.type !== 'ball' || m.seq > sent) send(ws, m);
    ws.queue = null;
  } catch (e) { console.error(e); ws.close(1011); }
});
await sub.subscribe('events', raw => {
  const m = JSON.parse(raw);
  for (const ws of wss.clients) if (ws.matchId === m.matchId) ws.queue ? ws.queue.push(m) : send(ws, raw);
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 30000);

if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) await users.updateOne(
  { email: process.env.ADMIN_EMAIL.toLowerCase() },
  { $set: { role: 'admin', name: 'Admin', hash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 10) } }, { upsert: true });

await users.updateOne({ email: 'fan@krikbuzz.test' },
  { $setOnInsert: { role: 'fan', name: 'Demo Fan', hash: await bcrypt.hash('watchcricket', 10) } }, { upsert: true });

// One simulator across all instances, elected through a Redis lock.
const me = randomUUID(); let busy = false;
setInterval(async () => {
  if (busy) return; busy = true;
  try {
    await redis.set('sim:leader', me, { NX: true, PX: 8000 });
    if (await redis.get('sim:leader') === me) { await redis.pExpire('sim:leader', 8000); await step('demo'); }
  } catch (e) { console.error(e); } finally { busy = false; }
}, 2500);
server.listen(PORT, () => console.log(`listening on ${PORT}`));
