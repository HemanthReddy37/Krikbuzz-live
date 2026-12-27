import test from 'node:test';
import assert from 'node:assert/strict';
const base = process.env.BASE_URL;
test('contract: health and ball replay', { skip: !base }, async () => {
  assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { status: 'ok' });
  const { balls } = await (await fetch(`${base}/api/matches/demo/balls?since=0`)).json();
  balls.forEach((b, i) => assert.equal(b.seq, i + 1));
});
