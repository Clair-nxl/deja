// Deterministic synthetic transcript corpus for the deja benchmark.
//
// The corpus mimics a busy developer machine: four agents, a few thousand
// sessions, tens of thousands of messages, mixed English / Chinese. Each of
// the 40 queries is planted into exactly one session; the filler text is
// validated to contain none of the query terms, so the expected hit for every
// query is unambiguous (and re-verified by brute force in run.mjs).
//
// Everything is seeded, so results are reproducible: same seed -> same files
// -> same index -> same numbers.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SEED = 20261222;
export const CORPUS_VERSION = 1;

/** Sessions per agent. WorkBuddy sessions are metadata-only, like the real adapter. */
export const SHAPE = { claude: 1500, codex: 750, gemini: 500, workbuddy: 250 };

export const EN_TEMPLATES = [
  'Refactored the settings loader so a malformed YAML file fails with the field name instead of a raw exception.',
  'Tweaked the spacing on the dashboard cards; the numbers no longer wobble when values change.',
  'The empty state for the history panel was a blank box, so it now explains what to do next.',
  'Moved the date formatting helper into its own module and added a few unit tests around the edge cases.',
  'The CLI printed a raw object when a flag was missing; it now shows usage examples for that subcommand.',
  'Fixed a layout overflow on narrow screens by letting the toolbar wrap onto a second row.',
  'Consolidated duplicate styles into a single class and removed a handful of unused variables.',
  'The docs still described the old function signature, so I rewrote the snippet and verified it runs.',
  'Split the long parser function into three small helpers; the error notes are easier to follow now.',
  'The build script used an absolute path and broke on another machine; switching to a relative path fixed it.',
  'Added a confirm step before deleting a saved view, because the undo toast was easy to miss.',
  'The table header stays pinned while scrolling so column names no longer scroll out of sight.',
  'Shortened the submit handler by moving validation into a small helper that returns a list of problems.',
  'The preview pane had a flicker on every keystroke; debouncing the render removed it.',
  'I noticed the README skipped the setup step for Windows, so I added a short note with the exact command.',
  'Renamed a confusing variable in the scheduler and added a comment explaining the ordering.',
  'The dropdown closed when clicking inside the input; stopping propagation on that click fixed it.',
  'Updated the sample config so every key has a one-line comment describing what it controls.',
  'The icon set looked inconsistent, so I redrew three of them on the same grid.',
  'Moved the sorting helper out of the render path; the list now updates without rebuilding every row.',
  'The error toast vanished after two seconds even when it had details, so it stays until dismissed.',
  'Made the export file name include the current date so repeated downloads do not collide.',
  'A stale comment described the old default value; corrected it to match the code.',
  'Converted a callback chain into async/await in the importer, which made the failure path readable.',
  'The footer overlapped the content on short pages; giving the wrapper a minimum height solved it.',
  'Grouped the environment checks at startup and printed one summary line instead of ten warnings.',
  'Simplified the tab switch animation by using a single class toggle instead of chaining timers.',
  'The markdown renderer escaped quotes inside code blocks; switching to a proper fence check fixed it.',
  'Added a small badge to the tab that shows how many unsaved edits are pending.',
  'Dropped an unused dependency from the bundle and the startup time improved slightly.',
];

export const ZH_TEMPLATES = [
  '把侧边栏的按钮改成圆角，顺手调了一下行高，看起来没那么挤。',
  '这个页面的表单字段太多，先把必填项挪到上面，其他的折叠起来。',
  '接口返回的字段名和文档对不上，前端按旧名字取，结果一直是空的。',
  '构建脚本里写死了路径，换一台机器就报找不到文件，改成相对路径了。',
  '测试数据里有一条超长的字符串，布局直接被撑破，加了换行。',
  '用户反馈说导出按钮点完没反应，查下来是回调函数名拼错了。',
  '把重复的样式合并到一个类里，顺手删掉几个没用到的变量。',
  '命令行参数想支持简写，于是把解析逻辑从一堆分支改成了一张映射表。',
  '文档里的示例代码还是旧接口，照着跑会报错，已经更新成新的写法。',
  '这个函数的嵌套太深，拆成三个小函数以后好读多了。',
  '表格在窄屏下横向溢出，加了一层横向滚动容器解决。',
  '同事说提交信息写得太随意，于是约定好每次写清楚改了什么。',
  '版本分支落后了三个提交，先合并再继续改，冲突只有一处。',
  '重构了一下配置加载顺序，默认值放最后，环境变量优先。',
  '导出的 Markdown 里多了一个空行，去掉了。',
  '这个报错只在旧版本出现，升级依赖以后就没再见过。',
  '把图标换成线性风格，整体看起来干净不少。',
  '表单提交前先做一次空值检查，提示文字改成中文。',
  '页面首次渲染有点慢，把不需要立刻显示的部分延后加载。',
  '脚本在 Windows 下路径分隔符会出问题，统一用正斜杠。',
  '首页的卡片间距不一致，用同一套边距重新排了一遍。',
  '筛选条件选多了以后会互相覆盖，改成按顺序拼接。',
  '导出的文件名里带上了日期，避免重复下载时冲突。',
  '提示条两秒就消失，细节还没看完就没了，改成手动关闭。',
  '下拉框在窄屏上会被截断，给它加了一个最小宽度。',
  '把一个回调套回调的写法改成了顺序执行，失败分支清楚很多。',
  '页脚的版权年份写死了，改成自动取当前年份。',
  '输入框粘贴超长文本时会卡一下，加了长度检查。',
  '把启动时的八条检查合并成一行汇总提示，清爽很多。',
  '预览区每敲一个字就闪一下，改成停顿后再刷新。',
];

const EN_USER_PREFIX = ['Can you look at this? ', 'Quick one: ', 'I hit something odd. ', 'Help me with this: ', 'Next task: ', ''];
const EN_ASSISTANT_PREFIX = ['', 'Done. ', 'Looking at it: ', 'Sure, ', 'Got it. '];
const ZH_USER_PREFIX = ['帮我看下：', '这个问题：', '接下来弄一下：', ''];
const ZH_ASSISTANT_PREFIX = ['', '搞定了。', '看了下，', '可以，'];

const WORKBUDDY_TITLES = [
  '整理项目文档与发布清单',
  '调整页面布局与样式细节',
  '排查构建脚本路径问题',
  '清理未使用的样式变量',
  '更新接口文档示例',
  '合并远程分支并解决冲突',
  '重构配置加载顺序',
  '修复窄屏下的布局溢出',
];

const PROJECTS = ['deja', 'langbot', 'webapp', 'infra', 'notes', 'tools'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

export function queryTerms(query) {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => term.toLowerCase());
}

/** Ideal IR semantics: every term is a (case-insensitive) substring of the text. */
export function matchesQuery(text, query) {
  const lower = text.toLowerCase();
  return queryTerms(query).every((term) => lower.includes(term));
}

function assertNoTermIn(text, terms, where) {
  const lower = text.toLowerCase();
  const bad = terms.find((term) => lower.includes(term));
  if (bad) throw new Error(`${where} contains forbidden term "${bad}": ${text}`);
}

function validatePools(queries) {
  const allTerms = [...new Set(queries.flatMap((q) => queryTerms(q.query)))];
  EN_TEMPLATES.forEach((t, i) => assertNoTermIn(t, allTerms, `EN_TEMPLATES[${i}]`));
  ZH_TEMPLATES.forEach((t, i) => assertNoTermIn(t, allTerms, `ZH_TEMPLATES[${i}]`));
  [...EN_USER_PREFIX, ...EN_ASSISTANT_PREFIX, ...ZH_USER_PREFIX, ...ZH_ASSISTANT_PREFIX, ...WORKBUDDY_TITLES].forEach((t) =>
    assertNoTermIn(t, allTerms, 'prefix/title'),
  );
}

const pad = (n, width) => String(n).padStart(width, '0');

function fillerMessage(rng, lang, role, terms) {
  const pool = lang === 'zh' ? ZH_TEMPLATES : EN_TEMPLATES;
  let text = pick(rng, pool);
  if (rng() < 0.35) text += (lang === 'zh' ? '' : ' ') + pick(rng, pool);
  const prefixes =
    role === 'user'
      ? lang === 'zh'
        ? ZH_USER_PREFIX
        : EN_USER_PREFIX
      : lang === 'zh'
        ? ZH_ASSISTANT_PREFIX
        : EN_ASSISTANT_PREFIX;
  const full = pick(rng, prefixes) + text;
  assertNoTermIn(full, terms, 'filler message');
  return full;
}

/**
 * Build the corpus under `outDir`. Returns stats plus the query ground truth
 * (each query's expected session key, verified unique).
 */
export function generateCorpus(outDir, queries, options = {}) {
  const shape = options.shape || SHAPE;
  const rng = mulberry32(options.seed ?? SEED);
  const allTerms = [...new Set(queries.flatMap((q) => queryTerms(q.query)))];
  validatePools(queries);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const sessions = [];
  const startBase = Date.parse('2026-10-01T00:00:00.000Z');
  let seq = 0;

  for (const [agent, count] of Object.entries(shape)) {
    for (let i = 0; i < count; i += 1) {
      const lang = rng() < 0.5 ? 'zh' : 'en';
      const project = pick(rng, PROJECTS);
      const start = startBase + seq * 20 * 60 * 1000;
      const session = {
        agent,
        index: seq,
        project,
        lang,
        start,
        id:
          agent === 'claude'
            ? `c1000000-0000-4000-8000-${pad(seq, 12)}`
            : agent === 'codex'
              ? `019b0d9e-0000-7000-8000-${pad(seq, 12)}`
              : agent === 'gemini'
                ? `gem-${pad(seq, 5)}`
                : `wb-${pad(seq, 4)}`,
        key:
          agent === 'claude'
            ? `claude:c1000000-0000-4000-8000-${pad(seq, 12)}`
            : agent === 'codex'
              ? `codex:019b0d9e-0000-7000-8000-${pad(seq, 12)}`
              : agent === 'gemini'
                ? `gemini:gem-${pad(seq, 5)}`
                : `workbuddy:wb-${pad(seq, 4)}`,
        messages: [],
      };
      if (agent !== 'workbuddy') {
        const messageCount = 8 + Math.floor(rng() * 8); // 8..15 messages
        for (let m = 0; m < messageCount; m += 1) {
          const role = m % 2 === 0 ? 'user' : 'assistant';
          session.messages.push({
            role,
            text: fillerMessage(rng, lang, role, allTerms),
            ts: start + m * (45_000 + Math.floor(rng() * 120_000)),
          });
        }
      }
      sessions.push(session);
      seq += 1;
    }
  }

  // ---- plant each query in a distinct session (message index 2, a user turn)
  const plantable = sessions.filter((s) => s.agent !== 'workbuddy');
  const used = new Set();
  for (let qi = 0; qi < queries.length; qi += 1) {
    const q = queries[qi];
    // Spread the planted sessions evenly across the whole corpus.
    let pos = Math.floor(((qi + 0.5) * plantable.length) / queries.length);
    while (used.has(pos)) pos = (pos + 1) % plantable.length;
    used.add(pos);
    const session = plantable[pos];
    // The planted sentence must match its own query and no other query.
    const hitBy = queries.filter((other) => matchesQuery(q.sentence, other.query)).map((o) => o.id);
    if (hitBy.length !== 1 || hitBy[0] !== q.id) {
      throw new Error(`planted sentence for ${q.id} matched [${hitBy.join(', ')}]`);
    }
    session.lang = q.lang;
    session.messages[2] = { role: 'user', text: q.sentence, ts: session.start + 120_000 };
    q.expectedKey = session.key;
  }

  // ---- write each agent's native format
  const jsonl = (rows) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
  const iso = (ms) => new Date(ms).toISOString();
  let bytes = 0;

  for (const session of sessions) {
    if (session.agent === 'claude') {
      const rows = [];
      for (const message of session.messages) {
        const base = {
          type: message.role,
          sessionId: session.id,
          cwd: `C:/work/${session.project}`,
          timestamp: iso(message.ts),
        };
        if (message.role === 'user') {
          rows.push({ ...base, message: { role: 'user', content: message.text } });
        } else {
          rows.push({
            ...base,
            message: {
              role: 'assistant',
              model: 'claude-sonnet-4-5',
              content: [{ type: 'text', text: message.text }],
            },
          });
        }
      }
      const rel = path.join('.claude', 'projects', `C--work-${session.project}`, `${session.id}.jsonl`);
      const file = path.join(outDir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const content = jsonl(rows);
      bytes += Buffer.byteLength(content);
      fs.writeFileSync(file, content, 'utf8');
    } else if (session.agent === 'codex') {
      const rows = [
        {
          type: 'session_meta',
          timestamp: iso(session.start),
          payload: { id: session.id, cwd: `C:/work/${session.project}` },
        },
      ];
      for (const message of session.messages) {
        rows.push({
          type: 'response_item',
          timestamp: iso(message.ts),
          payload: {
            type: 'message',
            role: message.role,
            content: [{ type: message.role === 'user' ? 'input_text' : 'output_text', text: message.text }],
          },
        });
      }
      const day = new Date(session.start);
      const rel = path.join(
        '.codex',
        'sessions',
        String(day.getUTCFullYear()),
        pad(day.getUTCMonth() + 1, 2),
        pad(day.getUTCDate(), 2),
        `rollout-${iso(session.start).replace(/[:.]/g, '-')}-${session.id}.jsonl`,
      );
      const file = path.join(outDir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const content = jsonl(rows);
      bytes += Buffer.byteLength(content);
      fs.writeFileSync(file, content, 'utf8');
    } else if (session.agent === 'gemini') {
      const payload = {
        sessionId: session.id,
        startTime: iso(session.start),
        lastUpdated: iso(session.messages[session.messages.length - 1].ts),
        messages: session.messages.map((message) => ({
          type: message.role === 'user' ? 'user' : 'gemini',
          content: message.text,
        })),
      };
      const projectDir = `project-${session.index % 6}`;
      const rel = path.join('.gemini', 'tmp', projectDir, 'chats', `session-${session.id}.json`);
      const file = path.join(outDir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const content = JSON.stringify(payload, null, 2);
      bytes += Buffer.byteLength(content);
      fs.writeFileSync(file, content, 'utf8');
    }
  }

  // WorkBuddy: metadata only, in its sqlite file.
  const wbDir = path.join(outDir, '.workbuddy');
  fs.mkdirSync(wbDir, { recursive: true });
  const wb = new DatabaseSync(path.join(wbDir, 'workbuddy.db'));
  wb.exec(
    `CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, custom_title TEXT, cwd TEXT, model TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT)`,
  );
  const insert = wb.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const session of sessions.filter((s) => s.agent === 'workbuddy')) {
    const title = WORKBUDDY_TITLES[session.index % WORKBUDDY_TITLES.length];
    assertNoTermIn(title, allTerms, 'workbuddy title');
    insert.run(
      session.id,
      title,
      null,
      `C:/work/${session.project}`,
      'deep-model',
      String(session.start),
      String(session.start + 3_600_000),
      null,
    );
  }
  wb.close();

  const byAgent = {};
  let messageCount = 0;
  for (const session of sessions) {
    const bucket = (byAgent[session.agent] ||= { sessions: 0, messages: 0 });
    bucket.sessions += 1;
    bucket.messages += session.messages.length;
    messageCount += session.messages.length;
  }

  return {
    version: CORPUS_VERSION,
    seed: options.seed ?? SEED,
    sessions: sessions.length,
    messages: messageCount,
    bytes,
    byAgent,
    queries: queries.map((q) => ({ id: q.id, lang: q.lang, category: q.category, query: q.query, expectedKey: q.expectedKey })),
    planted: new Map(queries.map((q) => [q.id, { sentence: q.sentence, expectedKey: q.expectedKey }])),
  };
}
