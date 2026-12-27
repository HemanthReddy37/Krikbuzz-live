export const bucketOf = r => r <= 5 ? '0-5' : r <= 10 ? '6-10' : '11+';
export const BUCKETS = ['0-5', '6-10', '11+'];
export const points = (pick, actual) =>
  [10, 3, 0][Math.abs(BUCKETS.indexOf(pick) - BUCKETS.indexOf(actual))];
export const oversText = legal => `${Math.floor(legal / 6)}.${legal % 6}`;
export const inningsOver = s => s.legal >= 120 || s.wickets >= 10 || (s.target != null && s.runs >= s.target);
export const nextOver = b => !b ? { innings: 1, over: 1 }
  : inningsOver(b.score) ? { innings: b.innings + 1, over: 1 }
  : { innings: b.innings, over: b.over + 1 };

const NAMES = [['Arjun','Vihaan','Kabir','Rohan','Ishaan','Dev','Neel','Aarav','Yash','Manav','Tarun'],
               ['Sameer','Karan','Nikhil','Farhan','Joel','Harsh','Pranav','Ritvik','Omar','Siddh','Varun']];
export const teamOf = innings => (innings - 1) % 2;
const OUTCOMES = [[0,30],[1,35],[2,9],[3,1],[4,11],[6,6],['W',5],['wd',3]];

export function nextBall(prev, rand = Math.random) {
  const fresh = !prev || inningsOver(prev.score);
  const innings = !prev ? 1 : prev.innings + (fresh ? 1 : 0);
  const s = fresh
    ? { runs: 0, wickets: 0, legal: 0, striker: 0, other: 1, target: prev && innings % 2 === 0 ? prev.score.runs + 1 : null }
    : { ...prev.score };
  const over = Math.floor(s.legal / 6) + 1;
  let n = rand() * 100;
  const [o] = OUTCOMES.find(([, w]) => (n -= w) < 0) ?? OUTCOMES[0];
  const wide = o === 'wd', wicket = o === 'W';
  const runs = wide ? 1 : wicket ? 0 : o;
  const bat = NAMES[teamOf(innings)], bowl = NAMES[1 - teamOf(innings)];
  const ball = { innings, over, ball: (s.legal % 6) + 1, runs, wide, wicket,
    batter: bat[s.striker], bowler: bowl[6 + (over % 5)] };
  s.runs += runs;
  if (!wide) s.legal++;
  if (wicket) { s.wickets++; s.striker = Math.min(s.wickets + 1, 10); }
  else if (!wide && runs % 2) [s.striker, s.other] = [s.other, s.striker];
  if (!wide && s.legal % 6 === 0) [s.striker, s.other] = [s.other, s.striker];
  ball.score = s;
  return ball;
}

export const template = b => `${b.bowler} to ${b.batter}: ${b.wicket ? 'OUT!' : b.wide ? 'wide ball' : b.runs === 0 ? 'no run' : b.runs === 4 ? 'FOUR!' : b.runs === 6 ? 'SIX!' : `${b.runs} run(s)`}`;

// All numbers in answers come from here, never from the LLM.
export function answer(intent, balls, player) {
  const no = "I can't answer that from this match's data.";
  if (!balls.length) return 'No balls have been bowled yet.';
  const last = balls.at(-1), s = last.score, bat = {}, bowl = {};
  for (const b of balls) {
    const p = bat[b.batter] ??= { runs: 0, balls: 0 };
    if (!b.wide) { p.runs += b.runs; p.balls++; }
    bowl[b.bowler] = (bowl[b.bowler] ?? 0) + (b.wicket ? 1 : 0);
  }
  const top = (o, f) => { const max = Math.max(...Object.values(o).map(f));
    return [Object.keys(o).filter(k => f(o[k]) === max).join(', '), max]; };
  switch (intent) {
    case 'score': return `${s.runs}/${s.wickets} after ${oversText(s.legal)} overs.`;
    case 'run_rate': return s.legal ? `The run rate is ${(s.runs * 6 / s.legal).toFixed(2)}.` : no;
    case 'top_scorer': { const [n, v] = top(bat, p => p.runs); return `Top scorer this innings: ${n}, ${v} runs.`; }
    case 'top_bowler': { const [n, v] = top(bowl, w => w); return v ? `Most wickets this innings: ${n}, ${v}.` : 'No wickets yet this innings.'; }
    case 'player': return bat[player] ? `${player}: ${bat[player].runs} runs off ${bat[player].balls} balls.` : no;
    case 'last_over': return `Over ${last.over} has ${balls.filter(b => b.over === last.over).reduce((t, b) => t + b.runs, 0)} runs so far.`;
    case 'target': return s.target ? `Target ${s.target}; ${Math.max(0, s.target - s.runs)} needed.` : 'This is the first innings, so there is no target.';
    default: return no;
  }
}

export function keywordIntent(q) {
  if (/will|predict|who.*win|yesterday|career|previous|last (match|innings)/i.test(q)) return 'unknown';
  return [['top_scorer', /top scorer|most runs/i], ['top_bowler', /most wickets|best bowler/i], ['run_rate', /run rate/i],
    ['target', /target|need/i], ['last_over', /(this|last) over/i], ['score', /^(what('s| is) the )?score\??$/i]]
    .find(([, re]) => re.test(q))?.[0] ?? 'unknown';
}
