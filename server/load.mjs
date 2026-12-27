import WebSocket from 'ws';
const base = (process.argv[2] || 'http://localhost:3000').replace(/^http/, 'ws').replace(/\/$/, '');
const seen = new Map(); let measuring = false, old = 0;
for (let i = 0; i < 50; i++) {
  const ws = new WebSocket(`${base}/ws?matchId=demo`);
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.type !== 'ball') return;
    if (!measuring) { old = Math.max(old, m.seq); return; }
    if (m.seq <= old) return;
    if (!seen.has(m.seq)) seen.set(m.seq, []);
    seen.get(m.seq).push(Date.now());
  });
  ws.on('error', e => console.error(e.message));
}
setTimeout(() => measuring = true, 5000);
setTimeout(() => {
  const rows = [...seen.values()].slice(0, -1);
  console.log({ balls: rows.length, incomplete: rows.filter(t => t.length < 50).length,
    worstSpreadMs: Math.max(0, ...rows.map(t => Math.max(...t) - Math.min(...t))) });
  process.exit();
}, 35000);
