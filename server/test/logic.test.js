import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/logic.js';
test('buckets and points', () => {
  assert.deepEqual([5, 6, 10, 11].map(L.bucketOf), ['0-5', '6-10', '6-10', '11+']);
  assert.deepEqual(L.BUCKETS.map(b => L.points(b, '0-5')), [10, 3, 0]);
});
test('wide adds a run but not a legal ball', () => {
  const b = L.nextBall(null, () => 0.99);
  assert.equal(b.score.runs, 1); assert.equal(b.score.legal, 0);
});
test('ten wickets ends the innings', () => {
  let b; for (let i = 0; i < 10; i++) b = L.nextBall(b, () => 0.94);
  assert.equal(b.score.wickets, 10);
  assert.deepEqual(L.nextOver(b), { innings: 2, over: 1 });
});
test('unanswerable questions are refused', () => assert.equal(L.keywordIntent('Who will win?'), 'unknown'));
