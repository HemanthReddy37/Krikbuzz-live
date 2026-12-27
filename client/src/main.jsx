import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import './style.css';

const api = async (path, body, token) => {
  const r = await fetch(`/api${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) } });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
};
const M = '/matches/demo';

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(button, onError) {
  const rec = new Speech(), form = button.form;
  rec.lang = 'en-IN';
  rec.onresult = e => { form.elements.question.value = e.results[0][0].transcript; form.requestSubmit(); };
  rec.onerror = () => onError('Could not hear you. Allow the microphone or type your question.');
  rec.start();
}

function App() {
  const [balls, setBalls] = useState([]), [chat, setChat] = useState([]), [board, setBoard] = useState([]);
  const [online, setOnline] = useState(false), [tab, setTab] = useState('Feed');
  const [me, setMe] = useState(() => JSON.parse(localStorage.getItem('me') || 'null'));
  const [summary, setSummary] = useState(null);
  const [note, setNote] = useState(''), [answer, setAnswer] = useState('');
  const seq = useRef(null);
  const loadBoard = () => api(`${M}/leaderboard`).then(d => setBoard(d.leaderboard)).catch(e => setNote(e.message));

  useEffect(() => {
    let ws, timer, closed = false;
    const connect = () => {
      const since = seq.current == null ? '' : `&since=${seq.current}`;
      ws = new WebSocket(`${location.protocol.replace('http', 'ws')}//${location.host}/ws?matchId=demo${since}`);
      ws.onopen = () => {
        setOnline(true); loadBoard();
        api(`${M}/summary`).then(d => setSummary(d.summary)).catch(() => {});
        api(`${M}/chat`).then(d => setChat(d.messages)).catch(e => setNote(e.message));
      };
      ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.type === 'ball') {
          if (seq.current != null && m.seq <= seq.current) return;
          if (seq.current != null && m.seq > seq.current + 1) return ws.close(); // gap: replay
          seq.current = m.seq; setBalls(b => [...b.slice(-59), m]);
        } else if (m.type === 'commentary') setBalls(b => b.map(x => x.seq === m.seq ? { ...x, text: m.text } : x));
        else if (m.type === 'summary') setSummary(m);
        else if (m.type === 'chat') setChat(c => [...c.slice(-49), m]);
        else loadBoard();
      };
      ws.onclose = () => { setOnline(false); if (!closed) timer = setTimeout(connect, 1000); };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws.close(); };
  }, []);

  const submit = fn => async e => {
    e.preventDefault(); const form = e.target, data = Object.fromEntries(new FormData(form, e.nativeEvent.submitter));
    setNote('');
    try { await fn(data); form.reset(); } catch (err) { setNote(err.message); }
  };
  const signIn = submit(async ({ mode, ...d }) => {
    const s = await api(`/auth/${mode}`, d); localStorage.setItem('me', JSON.stringify(s)); setMe(s);
  });
  const b = balls.at(-1), s = b?.score;
  const ended = s && (s.legal >= 120 || s.wickets >= 10 || (s.target != null && s.runs >= s.target));
  const next = !b ? { innings: 1, over: 1 } : ended ? { innings: b.innings + 1, over: 1 } : { innings: b.innings, over: b.over + 1 };
  const team = b && ['Hyderabad Hawks', 'Mumbai Mariners'][(b.innings - 1) % 2];

  const login = <form onSubmit={signIn} className="stack">
    <p>Log in to predict, chat and ask.</p>
    <input name="name" aria-label="Name (new accounts)" placeholder="Name (new accounts)" />
    <input name="email" type="email" aria-label="Email" placeholder="Email" required />
    <input name="password" type="password" aria-label="Password" placeholder="Password" required />
    <button name="mode" value="login">Log in</button><button name="mode" value="signup">Sign up</button>
  </form>;

  return <main>
    <header>
      <h1>Krikbuzz Live</h1>
      <p role="status">{online ? 'Live' : 'Reconnecting…'}</p>
      {s ? <>
        <h2>{team}</h2>
        <p className="score">{s.runs}/{s.wickets}</p>
        <p>{Math.floor(s.legal / 6)}.{s.legal % 6} overs, run rate {s.legal ? (s.runs * 6 / s.legal).toFixed(2) : '0.00'}{s.target && `, target ${s.target}`}</p>
      </> : <p>Waiting for the first ball…</p>}
    </header>
    {summary && <details>
      <summary>Innings {summary.innings} summary</summary>
      <p>{summary.headline}</p>
      <ul>{summary.highlights.map(h => <li key={h}>{h}</li>)}</ul>
    </details>}
    <nav>{['Feed', 'Predict', 'Chat', 'Ask'].map(t => <button key={t} aria-pressed={tab === t} onClick={() => { setTab(t); setNote(''); }}>{t}</button>)}</nav>
    {note && <p role="alert">{note}</p>}
    {tab === 'Feed' && <ol aria-live="polite">
      {!balls.length && <li>No balls yet.</li>}
      {[...balls].reverse().map(x => <li key={x.seq}>
        <span className={`ball ${x.wicket ? 'out' : x.runs >= 4 ? 'big' : ''}`}>{x.wicket ? 'W' : x.wide ? 'wd' : x.runs}</span>
        <span><small>{x.over - 1}.{x.ball}</small> {x.text}</span></li>)}
    </ol>}
    {tab === 'Predict' && <section>
      {me ? <form className="stack" onSubmit={submit(async d => {
        await api(`${M}/predictions`, { ...next, bucket: d.bucket }, me.token); setNote(`Predicted ${d.bucket} for over ${next.over}`);
      })}>
        <p>Runs in over {next.over}?</p>
        {['0-5', '6-10', '11+'].map(x => <button key={x} name="bucket" value={x}>{x}</button>)}
      </form> : login}
      <h3>Leaderboard</h3>
      <ol>{board.length ? board.map(r => <li key={r.userId}>{r.name}<b>{r.points}</b></li>) : <li>No predictions yet.</li>}</ol>
    </section>}
    {tab === 'Chat' && <section>
      <ol aria-live="polite">{chat.length ? chat.map(c => <li key={c.id}><b>{c.name}</b> {c.text}</li>) : <li>Start the conversation.</li>}</ol>
      {me ? <form className="stack" onSubmit={submit(d => api(`${M}/chat`, d, me.token))}>
        <input name="text" aria-label="Message" maxLength="300" required /><button>Send</button></form> : login}
    </section>}
    {tab === 'Ask' && <section>
      {me ? <form className="stack" onSubmit={submit(async d => { setAnswer('Checking…'); try { setAnswer((await api(`${M}/ask`, d, me.token)).answer); } catch (e) { setAnswer(''); throw e; } })}>
        <input name="question" aria-label="Question" placeholder="Who is the top scorer?" required /><button>Ask the match</button>
        {Speech && <button type="button" onClick={e => listen(e.currentTarget, setNote)}>Speak your question</button>}</form> : login}
      <p aria-live="polite">{answer}</p>
    </section>}
  </main>;
}
createRoot(document.getElementById('root')).render(<App />);
