export function renderUI(version: string): string {
  const html = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>déjà — your agents' memory, searchable</title>
<style>
  :root {
    --bg: #0a0b10; --panel: #0d0f16; --elev: #12151f; --elev2: #171b28;
    --line: #1f2433; --line2: #2a3044;
    --text: #e9ebf2; --muted: #8d95aa; --dim: #5d6478;
    --accent: #a78bfa; --accent-soft: rgba(167,139,250,.13);
    --mark: #fcd34d; --mark-bg: rgba(252,211,77,.16);
    --mono: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace;
    --sans: ui-sans-serif, -apple-system, "Segoe UI", Inter, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { background: var(--bg); color: var(--text); font-family: var(--sans); font-size: 15px; line-height: 1.55; -webkit-font-smoothing: antialiased; }
  button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
  a { color: inherit; text-decoration: none; }
  ::selection { background: rgba(167,139,250,.35); }
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-thumb { background: #232839; border-radius: 8px; border: 2px solid var(--bg); }
  ::-webkit-scrollbar-track { background: transparent; }

  .app { display: grid; grid-template-columns: 264px minmax(0, 1fr); min-height: 100vh; }
  .side { position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 22px; padding: 26px 18px 18px; border-right: 1px solid var(--line); background: linear-gradient(180deg, #0c0e15 0%, #090a0f 100%); overflow-y: auto; }
  .brand { display: flex; align-items: baseline; gap: 8px; padding: 0 6px; }
  .logo { font-size: 26px; font-weight: 700; letter-spacing: -0.03em; background: linear-gradient(100deg, #c4b5fd 0%, #a78bfa 45%, #fb923c 110%); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .ver { font: 11px/1 var(--mono); color: var(--dim); border: 1px solid var(--line); padding: 3px 6px; border-radius: 99px; }
  .tag { margin: 0; padding: 0 6px; color: var(--muted); font-size: 13px; line-height: 1.5; }

  .navlabel { padding: 0 6px; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--dim); }
  .agents { display: flex; flex-direction: column; gap: 3px; }
  .agent-btn { display: flex; align-items: center; gap: 9px; width: 100%; padding: 8px 10px; border-radius: 9px; color: var(--muted); font-size: 13.5px; text-align: left; transition: background .12s, color .12s; }
  .agent-btn:hover { background: rgba(255,255,255,.04); color: var(--text); }
  .agent-btn.on { background: var(--accent-soft); color: var(--text); }
  .agent-btn .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .agent-btn .ct { color: var(--dim); font: 11.5px/1 var(--mono); }
  .agent-btn.on .ct { color: var(--muted); }
  .pin { width: 8px; height: 8px; border-radius: 50%; background: var(--c, #8d95aa); box-shadow: 0 0 0 3px rgba(255,255,255,.05); flex: none; }

  .side-foot { margin-top: auto; display: flex; flex-direction: column; gap: 12px; padding: 0 6px; }
  .mini { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .mini .cell { background: var(--elev); border: 1px solid var(--line); border-radius: 10px; padding: 8px 8px 7px; }
  .mini .num { font: 600 15px/1.2 var(--mono); color: var(--text); }
  .mini .lab { font-size: 10.5px; color: var(--dim); text-transform: uppercase; letter-spacing: .06em; margin-top: 3px; }
  .privacy { display: flex; align-items: center; gap: 7px; font-size: 11.5px; color: var(--dim); }
  .privacy i { width: 6px; height: 6px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px rgba(52,211,153,.7); }

  main { min-width: 0; display: flex; flex-direction: column; }
  .top { position: sticky; top: 0; z-index: 20; padding: 22px 32px 16px; background: linear-gradient(180deg, rgba(10,11,16,.96) 70%, rgba(10,11,16,0)); backdrop-filter: blur(10px); }
  .searchwrap { position: relative; display: flex; align-items: center; max-width: 820px; }
  .searchwrap svg { position: absolute; left: 16px; width: 17px; height: 17px; color: var(--dim); pointer-events: none; }
  #q { width: 100%; padding: 15px 54px 15px 44px; border-radius: 14px; border: 1px solid var(--line2); background: var(--elev); color: var(--text); font: 15px/1.3 var(--sans); outline: none; transition: border-color .15s, box-shadow .15s, background .15s; }
  #q::placeholder { color: var(--dim); }
  #q:focus { border-color: rgba(167,139,250,.6); background: #141824; box-shadow: 0 0 0 4px rgba(167,139,250,.12), 0 12px 40px rgba(0,0,0,.35); }
  .kbd { position: absolute; right: 14px; font: 11px/1 var(--mono); color: var(--dim); border: 1px solid var(--line2); background: var(--panel); padding: 4px 7px; border-radius: 6px; pointer-events: none; }
  #q:focus + .kbd { opacity: 0; }
  .content { padding: 8px 32px 64px; max-width: 920px; width: 100%; }

  .listhead { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin: 6px 2px 14px; color: var(--muted); font-size: 13px; }
  .listhead .mono { font-family: var(--mono); color: var(--text); font-size: 12.5px; }
  .listhead .hint { color: var(--dim); font-size: 12px; }

  .card { display: block; width: 100%; text-align: left; padding: 16px 18px 15px; margin-bottom: 10px; border-radius: 14px; border: 1px solid var(--line); background: linear-gradient(180deg, rgba(20,23,33,.7), rgba(14,16,24,.7)); transition: border-color .14s, transform .14s, background .14s; }
  .card:hover { border-color: rgba(167,139,250,.45); background: var(--elev); transform: translateY(-1px); }
  .card-top { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
  .badge { display: inline-flex; align-items: center; gap: 6px; color: var(--c, var(--muted)); font-weight: 600; font-size: 12px; letter-spacing: .01em; }
  .badge i { width: 7px; height: 7px; border-radius: 50%; background: var(--c, var(--muted)); }
  .card-top .spacer { flex: 1; }
  .card-top .meta { font: 11.5px/1 var(--mono); color: var(--dim); }
  .tagpill { font-size: 10.5px; color: var(--dim); border: 1px solid var(--line2); border-radius: 99px; padding: 2px 7px; }
  .card-title { margin: 9px 0 6px; font-size: 16.5px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.4; overflow-wrap: anywhere; }
  .card-sub { display: flex; flex-wrap: wrap; gap: 6px 14px; color: var(--dim); font-size: 12px; }
  .card-sub .cwd { font-family: var(--mono); }
  .hits { margin-top: 11px; padding-top: 10px; border-top: 1px dashed var(--line); display: flex; flex-direction: column; gap: 7px; }
  .hit { display: flex; gap: 9px; align-items: baseline; font-size: 13px; color: #c3c9d9; line-height: 1.5; overflow-wrap: anywhere; }
  .hit-role { flex: none; font: 10.5px/1 var(--mono); text-transform: uppercase; letter-spacing: .05em; color: var(--dim); min-width: 58px; padding-top: 2px; }
  .hit .more { font-size: 11.5px; color: var(--dim); }
  mark { background: var(--mark-bg); color: var(--mark); border-radius: 3px; padding: 0 2px; }

  details.tool { margin: 8px 0 0; border: 1px solid var(--line); border-radius: 11px; background: rgba(15,17,25,.85); overflow: hidden; }
  details.tool summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 9px; padding: 9px 13px; font: 12px/1.4 var(--mono); color: var(--muted); }
  details.tool summary::-webkit-details-marker { display: none; }
  details.tool summary::before { content: "▸"; color: var(--dim); font-size: 11px; transition: transform .12s; }
  details.tool[open] summary::before { transform: rotate(90deg); }
  details.tool summary .ttool { color: #c4b5fd; }
  details.tool summary .tsize { margin-left: auto; color: var(--dim); font-size: 11px; }
  details.tool pre { margin: 0; padding: 4px 14px 13px; border-top: 1px solid var(--line); font: 12.5px/1.6 var(--mono); color: #b7bfd4; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 420px; overflow: auto; }

  .reader-head { margin: 8px 0 22px; }
  .back { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--muted); padding: 6px 10px 6px 6px; margin-left: -6px; border-radius: 8px; }
  .back:hover { background: rgba(255,255,255,.05); color: var(--text); }
  .r-title { margin: 12px 0 12px; font-size: 25px; line-height: 1.32; font-weight: 680; letter-spacing: -0.025em; overflow-wrap: anywhere; }
  .r-meta { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; color: var(--muted); font-size: 12.5px; }
  .r-meta .chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 99px; border: 1px solid var(--line); background: var(--elev); }
  .r-meta .chip.mono { font-family: var(--mono); font-size: 11.5px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .r-actions { margin-top: 14px; display: flex; gap: 8px; flex-wrap: wrap; }
  .btn { display: inline-flex; align-items: center; gap: 7px; padding: 8px 13px; border-radius: 9px; border: 1px solid var(--line2); background: var(--elev); color: var(--text); font-size: 12.5px; transition: border-color .12s, background .12s; }
  .btn:hover { border-color: rgba(167,139,250,.55); background: var(--elev2); }

  .notice { display: flex; gap: 12px; padding: 14px 16px; border-radius: 12px; border: 1px solid rgba(252,211,77,.25); background: rgba(252,211,77,.06); color: #e9d9a8; font-size: 13px; margin-bottom: 8px; }
  .notice b { color: var(--mark); font-weight: 600; }

  .thread { display: flex; flex-direction: column; gap: 20px; }
  .msg { position: relative; border-radius: 14px; padding: 14px 18px 15px; overflow-wrap: anywhere; }
  .msg .mrole { display: flex; align-items: center; gap: 7px; margin-bottom: 7px; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--dim); font-weight: 600; }
  .msg .mtext { white-space: pre-wrap; font-size: 14.5px; line-height: 1.68; color: #dde1ec; }
  .msg.user { background: linear-gradient(180deg, rgba(167,139,250,.085), rgba(167,139,250,.03)); border: 1px solid rgba(167,139,250,.22); }
  .msg.user .mrole { color: #b9a8f7; }
  .msg.assistant { padding-left: 19px; border-left: 2px solid var(--line2); border-radius: 0; }
  .msg.assistant .mrole { color: var(--muted); }
  .msg.tool { padding: 0; }
  .msg.tool details.tool { margin: 0; }
  .msg.system { color: var(--muted); font-size: 13px; border: 1px dashed var(--line); }

  .empty { margin-top: 10vh; text-align: center; padding: 24px; }
  .empty .big { font-size: 30px; font-weight: 700; letter-spacing: -0.03em; background: linear-gradient(100deg, #c4b5fd, #fb923c); -webkit-background-clip: text; background-clip: text; color: transparent; margin-bottom: 10px; }
  .empty p { color: var(--muted); max-width: 520px; margin: 0 auto 8px; font-size: 14px; }
  .empty code { font-family: var(--mono); font-size: 12.5px; background: var(--elev); border: 1px solid var(--line); border-radius: 6px; padding: 2px 6px; color: #c4b5fd; }
  .sugg { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
  .sugg button { padding: 7px 12px; border-radius: 99px; border: 1px solid var(--line2); background: var(--elev); font-size: 12.5px; color: var(--muted); }
  .sugg button:hover { color: var(--text); border-color: rgba(167,139,250,.5); }

  .loading { color: var(--dim); font-size: 13px; padding: 22px 4px; }
  .err { color: #fca5a5; font-size: 13px; padding: 14px 16px; border: 1px solid rgba(248,113,113,.3); background: rgba(248,113,113,.07); border-radius: 12px; }

  @media (max-width: 860px) {
    .app { grid-template-columns: 1fr; }
    .side { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--line); padding: 16px; gap: 14px; }
    .agents { flex-direction: row; flex-wrap: wrap; }
    .agent-btn { width: auto; }
    .side-foot { margin-top: 0; flex-direction: row; flex-wrap: wrap; align-items: center; }
    .mini { flex: 1; min-width: 220px; }
    .top { padding: 14px 16px 10px; }
    .content { padding: 6px 16px 48px; }
  }
</style>
</head>
<body>
<div class="app">
  <aside class="side">
    <div>
      <div class="brand"><span class="logo">déjà</span><span class="ver">__VERSION__</span></div>
      <p class="tag">Search every AI agent session on this machine.</p>
    </div>
    <div>
      <div class="navlabel">Agents</div>
      <nav id="agents" class="agents" style="margin-top:8px"></nav>
    </div>
    <div class="side-foot">
      <div id="mini" class="mini"></div>
      <div class="privacy"><i></i>100% local · no telemetry</div>
    </div>
  </aside>
  <main>
    <header class="top">
      <div class="searchwrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>
        <input id="q" type="search" placeholder="Search your agent memory…" autocomplete="off" spellcheck="false" />
        <span class="kbd">/</span>
      </div>
    </header>
    <section id="content" class="content"><div class="loading">Loading…</div></section>
  </main>
</div>
<script>
(function () {
  var AGENTS = {
    claude: { label: 'Claude Code', color: '#d97757' },
    codex: { label: 'Codex', color: '#10a37f' },
    workbuddy: { label: 'WorkBuddy', color: '#5b9dff' },
    gemini: { label: 'Gemini CLI', color: '#8ab4f8' }
  };
  var state = { q: '', agent: '', sessions: [], stats: null, session: null, reqId: 0 };
  var content = document.getElementById('content');
  var input = document.getElementById('q');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function escRe(s) { return s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'); }
  function terms() { return state.q.trim().split(/ +/).filter(Boolean); }
  function hl(text) {
    var out = esc(text);
    terms().forEach(function (t) {
      var e = esc(t);
      if (!e) return;
      try { out = out.replace(new RegExp(escRe(e), 'gi'), function (m) { return '<mark>' + m + '</mark>'; }); } catch (err) {}
    });
    return out;
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var sameYear = d.getFullYear() === new Date().getFullYear();
    var opts = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false };
    if (!sameYear) opts.year = 'numeric';
    return d.toLocaleString('en-US', opts);
  }
  function shortCwd(cwd) {
    if (!cwd) return '';
    var parts = String(cwd).split(String.fromCharCode(92)).join('/').split('/').filter(Boolean);
    return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : parts.join('/');
  }
  function agentMeta(id) { return AGENTS[id] || { label: id, color: '#8d95aa' }; }
  function agentBadge(id) {
    var a = agentMeta(id);
    return '<span class="badge" style="--c:' + a.color + '"><i></i>' + esc(a.label) + '</span>';
  }
  function roleLabel(role, tool) {
    if (role === 'user') return 'You';
    if (role === 'assistant') return 'Agent';
    if (role === 'tool') return tool || 'tool';
    if (role === 'title') return 'Title';
    return role || '';
  }
  function api(path) {
    return fetch(path).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function syncHash() {
    var parts = [];
    if (state.session) parts.push('s=' + encodeURIComponent(state.session.key));
    if (state.q.trim()) parts.push('q=' + encodeURIComponent(state.q.trim()));
    if (state.agent) parts.push('agent=' + encodeURIComponent(state.agent));
    try { history.replaceState(null, '', parts.length ? '#' + parts.join('&') : '#'); } catch (e) {}
  }

  function renderStats() {
    var st = state.stats;
    if (!st) return;
    document.getElementById('mini').innerHTML =
      '<div class="cell"><div class="num">' + fmtNum(st.sessions) + '</div><div class="lab">sessions</div></div>' +
      '<div class="cell"><div class="num">' + fmtNum(st.messages) + '</div><div class="lab">messages</div></div>' +
      '<div class="cell"><div class="num">' + fmtNum(st.agents.length) + '</div><div class="lab">agents</div></div>';
    var total = st.sessions;
    var html = '<button class="agent-btn' + (state.agent === '' ? ' on' : '') + '" data-agent=""><span class="pin" style="--c:#a78bfa"></span><span class="nm">All agents</span><span class="ct">' + fmtNum(total) + '</span></button>';
    st.agents.forEach(function (a) {
      var m = agentMeta(a.agent);
      html += '<button class="agent-btn' + (state.agent === a.agent ? ' on' : '') + '" data-agent="' + esc(a.agent) + '"><span class="pin" style="--c:' + m.color + '"></span><span class="nm">' + esc(m.label) + '</span><span class="ct">' + fmtNum(a.sessions) + '</span></button>';
    });
    var nav = document.getElementById('agents');
    nav.innerHTML = html;
    Array.prototype.forEach.call(nav.querySelectorAll('.agent-btn'), function (btn) {
      btn.addEventListener('click', function () {
        state.agent = btn.getAttribute('data-agent') || '';
        state.session = null;
        renderStats();
        loadList();
      });
    });
    input.placeholder = st.sessions
      ? 'Search ' + fmtNum(st.messages) + ' messages across ' + fmtNum(st.agents.length) + ' agent' + (st.agents.length === 1 ? '' : 's') + '…'
      : 'No sessions indexed yet…';
  }

  function hitHtml(h) {
    return '<div class="hit"><span class="hit-role">' + esc(roleLabel(h.role, h.toolName)) + '</span><span>' + hl(h.snippet) + '</span></div>';
  }
  function cardHtml(s) {
    var allHits = s.hits || [];
    var shownHits = allHits.filter(function (h) { return h.role !== 'title'; });
    var titleHits = allHits.length - shownHits.length;
    var moreCount = Math.max(0, (s.hitCount || 0) - titleHits - shownHits.length);
    var hits = '';
    if (shownHits.length || moreCount) {
      hits = '<div class="hits">' + shownHits.map(hitHtml).join('') +
        (moreCount ? '<div class="hit"><span class="hit-role"></span><span class="more">+' + moreCount + ' more match' + (moreCount === 1 ? '' : 'es') + ' in this session</span></div>' : '') +
        '</div>';
    }
    var sub = '';
    if (s.cwd) sub += '<span class="cwd" title="' + esc(s.cwd) + '">' + esc(shortCwd(s.cwd)) + '</span>';
    if (s.model) sub += '<span>' + esc(s.model) + '</span>';
    return '<button class="card" data-key="' + esc(s.key) + '">' +
      '<div class="card-top">' + agentBadge(s.agent) + '<span>·</span><span>' + esc(fmtDate(s.updatedAt)) + '</span><span class="spacer"></span>' +
      (s.metadataOnly ? '<span class="tagpill">index only</span>' : '<span class="meta">' + fmtNum(s.messageCount) + ' msg' + (s.messageCount === 1 ? '' : 's') + '</span>') +
      (s.tokens ? '<span class="meta">' + fmtNum(s.tokens) + ' tok</span>' : '') +
      '</div>' +
      '<div class="card-title">' + hl(s.title) + '</div>' +
      (sub ? '<div class="card-sub">' + sub + '</div>' : '') +
      hits + '</button>';
  }

  function renderList() {
    if (state.session) return;
    var q = state.q.trim();
    if (!state.sessions.length) {
      var label = state.agent ? agentMeta(state.agent).label : 'any agent';
      if (q) {
        content.innerHTML = '<div class="empty"><div class="big">No matches</div><p>Nothing in ' + esc(label) + ' history matches <code>' + esc(q) + '</code>.</p><div class="sugg"><button data-clear="1">Clear search</button></div></div>';
        var c = content.querySelector('[data-clear]');
        if (c) c.addEventListener('click', function () { input.value = ''; state.q = ''; loadList(); input.focus(); });
      } else {
        content.innerHTML = '<div class="empty"><div class="big">Nothing indexed yet</div><p>deja looks in <code>~/.claude/projects</code>, <code>~/.codex/sessions</code>, <code>~/.workbuddy</code> and <code>~/.gemini/tmp</code>.</p><p>Start a session with any supported agent, then run <code>deja index</code>.</p></div>';
      }
      return;
    }
    var head = q
      ? state.sessions.length + ' session' + (state.sessions.length === 1 ? '' : 's') + ' matching <span class="mono">“' + esc(q) + '”</span>'
      : 'Recent sessions';
    content.innerHTML = '<div class="listhead"><div>' + head + '</div><div class="hint">click a session to read it</div></div>' +
      state.sessions.map(cardHtml).join('');
    Array.prototype.forEach.call(content.querySelectorAll('.card'), function (card) {
      card.addEventListener('click', function () { openSession(card.getAttribute('data-key')); });
    });
    syncHash();
  }

  function loadList() {
    var id = ++state.reqId;
    var q = state.q.trim();
    var params = [];
    if (q) params.push('q=' + encodeURIComponent(q));
    if (state.agent) params.push('agent=' + encodeURIComponent(state.agent));
    return api('/api/sessions' + (params.length ? '?' + params.join('&') : ''))
      .then(function (data) {
        if (id !== state.reqId) return;
        state.sessions = data.sessions || [];
        renderList();
      })
      .catch(function (err) {
        if (id !== state.reqId) return;
        content.innerHTML = '<div class="err">Could not load sessions: ' + esc(err.message) + '</div>';
      });
  }

  function messageHtml(m) {
    if (m.role === 'user') {
      return '<div class="msg user"><div class="mrole">You</div><div class="mtext">' + hl(m.text) + '</div></div>';
    }
    if (m.role === 'assistant') {
      return '<div class="msg assistant"><div class="mrole">Assistant</div><div class="mtext">' + hl(m.text) + '</div></div>';
    }
    if (m.role === 'tool') {
      var body = m.text || '';
      return '<div class="msg tool"><details class="tool"><summary><span class="ttool">' + esc(m.toolName || 'tool') + '</span><span class="tsize">' + fmtNum(body.length) + ' chars</span></summary><pre>' + hl(body) + '</pre></details></div>';
    }
    return '';
  }

  function renderReader() {
    var s = state.session;
    if (!s) { renderList(); return; }
    var meta = '';
    if (s.cwd) meta += '<span class="chip mono" title="' + esc(s.cwd) + '">' + esc(shortCwd(s.cwd)) + '</span>';
    if (s.model) meta += '<span class="chip mono">' + esc(s.model) + '</span>';
    meta += '<span class="chip">' + esc(fmtDate(s.updatedAt)) + '</span>';
    if (!s.metadataOnly) meta += '<span class="chip">' + fmtNum(s.messages.length) + ' messages</span>';
    if (s.tokens) meta += '<span class="chip">' + fmtNum(s.tokens) + ' tokens</span>';

    var body = '';
    if (s.metadataOnly) {
      body += '<div class="notice"><span>▤</span><div><b>Index only.</b> ' + esc(agentMeta(s.agent).label) + ' keeps session metadata locally (title, folder, timestamps) but not the transcript, so there is nothing to read here yet.</div></div>';
    } else {
      body = '<div class="thread">' + s.messages.filter(function (m) { return m.role !== 'title'; }).map(messageHtml).join('') + '</div>';
    }

    content.innerHTML =
      '<div class="reader-head">' +
        '<button class="back" id="back">← Back to results</button>' +
        '<div class="r-title">' + hl(s.title) + '</div>' +
        '<div class="r-meta">' + agentBadge(s.agent) + meta + '</div>' +
        '<div class="r-actions">' +
          '<a class="btn" href="/api/export/' + encodeURIComponent(s.key) + '.md" download>↓ Export Markdown</a>' +
          '<button class="btn" id="copykey">Copy session key</button>' +
        '</div>' +
      '</div>' + body;

    document.getElementById('back').addEventListener('click', function () { state.session = null; renderReader(); window.scrollTo(0, 0); });
    var copyBtn = document.getElementById('copykey');
    copyBtn.addEventListener('click', function () {
      var done = function () { copyBtn.textContent = 'Copied ✓'; setTimeout(function () { copyBtn.textContent = 'Copy session key'; }, 1400); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s.key).then(done, done);
      else done();
    });
    window.scrollTo(0, 0);
    syncHash();
  }

  function openSession(key) {
    state.session = null;
    api('/api/sessions/' + encodeURIComponent(key))
      .then(function (s) { state.session = s; renderReader(); })
      .catch(function (err) { content.innerHTML = '<div class="err">Could not open session: ' + esc(err.message) + '</div>'; });
  }

  var timer = null;
  input.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.q = input.value;
      state.session = null;
      loadList();
    }, 160);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement !== input) { e.preventDefault(); input.focus(); input.select(); return; }
    if (e.key === 'Escape') {
      if (state.session) { state.session = null; renderReader(); }
      else if (document.activeElement === input) { input.value = ''; state.q = ''; loadList(); input.blur(); }
    }
  });

  var hashParams = new URLSearchParams(location.hash.slice(1));
  state.q = hashParams.get('q') || '';
  state.agent = hashParams.get('agent') || '';
  var initialKey = hashParams.get('s');
  if (state.q) input.value = state.q;

  api('/api/stats').then(function (st) {
    state.stats = st;
    renderStats();
    return loadList();
  }).then(function () {
    if (initialKey) openSession(initialKey);
  }).catch(function (err) {
    content.innerHTML = '<div class="err">Could not reach the deja index: ' + esc(err.message) + '</div>';
  });
})();
</script>
</body>
</html>`;
  return html.replace('__VERSION__', version);
}
