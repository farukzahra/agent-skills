#!/usr/bin/env node
// HackerRank solver workspace/state helper. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const LANGUAGE_ALIASES = {
  sql: 'mysql', python: 'python3', cpp: 'cpp14', 'c++': 'cpp14', js: 'javascript',
};

function normalizeLanguage(value) {
  const s = String(value || '').toLowerCase();
  return LANGUAGE_ALIASES[s] || s;
}

const FILE_HINTS = {
  java: { source: 'Solution.java', paste: 'submission.txt' },
  java8: { source: 'Solution.java', paste: 'submission.txt' },
  java15: { source: 'Solution.java', paste: 'submission.txt' },
  kotlin: { source: 'solution.kt', paste: 'submission.txt' },
  python: { source: 'solution.py', paste: 'submission.txt' },
  python3: { source: 'solution.py', paste: 'submission.txt' },
  pypy: { source: 'solution.py', paste: 'submission.txt' },
  pypy3: { source: 'solution.py', paste: 'submission.txt' },
  javascript: { source: 'solution.js', paste: 'submission.txt' },
  cpp: { source: 'solution.cpp', paste: 'submission.txt' },
  cpp14: { source: 'solution.cpp', paste: 'submission.txt' },
  c: { source: 'solution.c', paste: 'submission.txt' },
  mysql: { source: 'solution.sql', paste: 'solution.sql' },
  sql: { source: 'solution.sql', paste: 'solution.sql' },
  oracle: { source: 'solution.sql', paste: 'solution.sql' },
  db2: { source: 'solution.sql', paste: 'solution.sql' },
  tsql: { source: 'solution.sql', paste: 'solution.sql' },
};

function nowIso() {
  return new Date().toISOString();
}

function runIdNow() {
  return nowIso().replace(/[:.]/g, '-');
}

export function getHome(env = process.env) {
  if (env.HACKERRANK_HOME) return path.resolve(env.HACKERRANK_HOME);
  if (process.platform === 'win32' && fs.existsSync('C:\\repo')) return 'C:\\repo\\hackerrank';
  return path.join(os.homedir(), 'hackerrank');
}

function dirs(home) {
  return {
    home,
    solutions: path.join(home, 'solutions'),
    runs: path.join(home, 'runs'),
    state: path.join(home, 'state.json'),
    history: path.join(home, 'history.jsonl'),
  };
}

function ensureHome(home) {
  const d = dirs(home);
  for (const dir of [d.home, d.solutions, d.runs]) fs.mkdirSync(dir, { recursive: true });
  return d;
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function readState(home) {
  return readJson(dirs(home).state, { version: 1, activeRun: null });
}

function writeState(home, state) {
  writeJson(dirs(home).state, state);
}

function readHistory(home) {
  const file = dirs(home).history;
  if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* ignore bad line */ }
  }
  return out;
}

function appendHistory(home, record) {
  const file = dirs(home).history;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + '\n', 'utf8');
}

function latestHistoryByKey(records) {
  const map = new Map();
  for (const rec of records) map.set(`${rec.language}:${rec.slug}`, rec);
  return map;
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq >= 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; }
    else out[key] = true;
  }
  return out;
}

function boolArg(v, fallback = false) {
  if (v === undefined) return fallback;
  if (typeof v === 'boolean') return v;
  return /^(1|true|yes|y|sim)$/i.test(String(v));
}

function numberArg(v, fallback = null) {
  if (v === undefined || v === true || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function computeSummary(run) {
  const counts = { total: 0, ready: 0, failed: 0, skipped: 0, pending: 0, in_progress: 0 };
  const ready = [], failed = [], skipped = [], pending = [];
  for (const item of run?.queue || []) {
    counts.total++;
    const brief = {
      slug: item.slug, title: item.title, language: item.language,
      difficulty: item.difficulty, score: item.score, solutionDir: item.solutionDir || null,
      validated: item.validated ?? null, error: item.error || null,
    };
    if (item.status === 'ready') { counts.ready++; ready.push(brief); }
    else if (item.status === 'failed') { counts.failed++; failed.push(brief); }
    else if (item.status === 'skipped') { counts.skipped++; skipped.push(brief); }
    else if (item.status === 'in_progress') { counts.in_progress++; pending.push({ ...brief, status: 'in_progress' }); }
    else { counts.pending++; pending.push({ ...brief, status: 'pending' }); }
  }
  const done = counts.pending === 0 && counts.in_progress === 0;
  let reason = done ? 'completed' : 'in_progress';
  if (!done && run?.deadlineAt && Date.now() > Date.parse(run.deadlineAt)) reason = 'time_budget';
  return {
    runId: run?.id || null,
    filters: run?.filters || null,
    createdAt: run?.createdAt || null,
    updatedAt: run?.updatedAt || null,
    deadlineAt: run?.deadlineAt || null,
    completedAt: run?.completedAt || null,
    pausedAt: run?.pausedAt || null,
    done,
    reason,
    counts,
    ready, failed, skipped, pending,
  };
}

function snapshot(home, run) {
  const d = ensureHome(home);
  writeJson(path.join(d.runs, `${run.id}.json`), run);
}

function print(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

function cmdInit(home) {
  const d = ensureHome(home);
  print({
    home: d.home, statePath: d.state, historyPath: d.history,
    solutionsDir: d.solutions, runsDir: d.runs,
    activeRun: readState(home).activeRun?.id || null,
  });
}

function cmdPlan(home, args) {
  const catalogFile = args.catalog;
  if (!catalogFile) throw new Error('plan requires --catalog <file>');
  const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8').replace(/^\uFEFF/, ''));
  const rawList = Array.isArray(catalog) ? catalog : catalog.challenges;
  if (!Array.isArray(rawList)) throw new Error('catalog must be an array or {challenges:[...]}');
  const language = normalizeLanguage(args.language || args.lang);
  if (!language) throw new Error('plan requires --language <language>');
  const domain = args.domain || catalog.domain || 'general';
  const difficulties = String(args.difficulty || '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const minScore = numberArg(args['min-score']);
  const maxScore = numberArg(args['max-score']);
  const retry = boolArg(args.retry, false);
  const all = boolArg(args.all, false);
  const requestedCount = all || args.count === 'all' ? Infinity
    : numberArg(args.count, 5);
  if (!(requestedCount > 0)) throw new Error('--count must be a positive number, or use --all');
  const sort = args.sort === 'score' ? 'score' : 'order';
  const history = latestHistoryByKey(readHistory(home));

  let skippedByHistory = 0;
  let candidates = [];
  rawList.forEach((raw, index) => {
    const slug = raw.slug || (raw.url || '').match(/\/challenges\/([^/?#]+)/)?.[1];
    if (!slug) return;
    if (raw.solved) return;
    const difficulty = String(raw.difficulty || '');
    if (difficulties.length && !difficulties.includes(difficulty.toLowerCase())) return;
    const score = Number(raw.score ?? 0);
    if (minScore !== null && score < minScore) return;
    if (maxScore !== null && score > maxScore) return;
    const prev = history.get(`${language}:${slug}`);
    if (prev?.status === 'ready') { skippedByHistory++; return; }
    if (!retry && prev && (prev.status === 'failed' || prev.status === 'skipped')) {
      skippedByHistory++; return;
    }
    candidates.push({
      slug,
      title: raw.title || raw.name || slug,
      url: raw.url || `https://www.hackerrank.com/challenges/${slug}/problem`,
      domain,
      difficulty: difficulty || raw.difficulty_name || '',
      score,
      language,
      status: 'pending',
      startedAt: null,
      finishedAt: null,
      solutionDir: null,
      validated: null,
      error: null,
      order: index,
    });
  });

  if (sort === 'score') {
    candidates.sort((a, b) => (b.score - a.score) || (a.order - b.order));
  }
  const queue = candidates.slice(0, requestedCount === Infinity ? candidates.length : requestedCount)
    .map(({ order, ...item }) => item);
  const now = nowIso();
  const run = {
    id: runIdNow(),
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    pausedAt: null,
    deadlineAt: null,
    filters: {
      domain, language,
      difficulty: difficulties.length ? difficulties : null,
      count: requestedCount === Infinity ? 'all' : requestedCount,
      sort, retry, minScore, maxScore,
    },
    queue,
    current: null,
  };
  if (args.minutes !== undefined) {
    const minutes = numberArg(args.minutes);
    if (minutes === null || minutes <= 0) throw new Error('--minutes must be a positive number');
    run.deadlineAt = new Date(Date.now() + minutes * 60000).toISOString();
  } else if (args.deadline) {
    const t = Date.parse(args.deadline);
    if (!Number.isFinite(t)) throw new Error('--deadline must be an ISO date');
    run.deadlineAt = new Date(t).toISOString();
  }
  const state = readState(home);
  state.version = 1;
  state.activeRun = run;
  writeState(home, state);
  snapshot(home, run);
  print({
    runId: run.id, filters: run.filters, deadlineAt: run.deadlineAt,
    queue, queued: queue.length, matchingUnsolved: candidates.length,
    skippedByHistory,
  });
}

function cmdResume(home) {
  const run = readState(home).activeRun;
  if (!run) {
    print({ ok: false, error: 'no_active_run', hint: 'Start a new run with plan.' });
    process.exitCode = 1;
    return;
  }
  print({ ok: true, activeRun: run, summary: computeSummary(run) });
}

function cmdNext(home) {
  const d = ensureHome(home);
  const state = readState(home);
  const run = state.activeRun;
  if (!run) { print({ done: true, reason: 'no_active_run' }); return; }
  const now = nowIso();
  let item = run.queue.find(i => i.status === 'pending' || i.status === 'in_progress');
  const deadlinePassed = Boolean(run.deadlineAt && Date.now() > Date.parse(run.deadlineAt));
  if (!item) {
    if (!run.completedAt) run.completedAt = now;
    run.current = null;
    run.updatedAt = now;
    writeState(home, state);
    snapshot(home, run);
    print({ done: true, reason: 'completed', summary: computeSummary(run) });
    return;
  }
  if (deadlinePassed && item.status === 'pending') {
    run.updatedAt = now;
    writeState(home, state);
    snapshot(home, run);
    print({ done: true, reason: 'time_budget', summary: computeSummary(run) });
    return;
  }
  const resumed = item.status === 'in_progress';
  if (!resumed) {
    item.status = 'in_progress';
    item.startedAt = now;
  }
  run.current = { slug: item.slug, language: item.language };
  run.updatedAt = now;
  run.pausedAt = null;
  writeState(home, state);
  snapshot(home, run);
  print({
    done: false, resumed, deadlinePassed, item,
    summary: computeSummary(run),
  });
}

function statementMarkdown(raw, meta) {
  const lines = [];
  lines.push(`# ${raw.name || raw.title || raw.slug}`, '');
  lines.push(`- URL: ${raw.url || ''}`);
  lines.push(`- Language: \`${meta.language}\``);
  lines.push(`- Difficulty: ${raw.difficulty || 'unknown'}`);
  lines.push(`- Max score: ${raw.score ?? 'unknown'}`);
  lines.push(`- Locked skeleton: ${meta.hasLockedSkeleton ? 'yes' : 'no'}`, '');
  const add = (title, value) => {
    if (value && String(value).trim()) lines.push(`## ${title}`, '', String(value).trim(), '');
  };
  add('Problem', raw.statement);
  add('Input Format', raw.inputFormat);
  add('Output Format', raw.outputFormat);
  add('Constraints', raw.constraints);
  const samples = Array.isArray(raw.samples) ? raw.samples : [];
  if (samples.length) {
    lines.push('## Samples', '');
    samples.forEach((s, i) => {
      lines.push(`### Sample ${i + 1}`, '', 'Input:', '```text', String(s.input ?? '').trimEnd(), '```', '', 'Output:', '```text', String(s.output ?? '').trimEnd(), '```', '');
    });
  }
  const t = raw.template || {};
  const addBlock = (title, value) => {
    if (value && String(value).trim()) lines.push(`### ${title}`, '', '```text', String(value).replace(/```/g, '`\\`\\`'), '```', '');
  };
  if (Object.values(t).some(v => v && String(v).trim())) {
    lines.push('## Editor templates', '');
    addBlock('Locked head (skeleton)', t.skeletonHead);
    addBlock('Editable stub', t.stub);
    addBlock('Locked tail (skeleton)', t.skeletonTail);
    addBlock('Fallback head (no skeleton)', t.head);
    addBlock('Fallback tail (no skeleton)', t.tail);
  }
  if (Array.isArray(raw.images) && raw.images.length) {
    lines.push('## Images in statement', '');
    for (const img of raw.images) lines.push(`- ${img.alt || 'image'}: ${img.src}`);
    lines.push('');
  }
  return lines.join('\n');
}

function cmdImport(home, args) {
  if (!args.raw) throw new Error('import requires --raw <file>');
  const raw = JSON.parse(fs.readFileSync(args.raw, 'utf8').replace(/^\uFEFF/, ''));
  const language = normalizeLanguage(args.language || raw.language);
  if (!language) throw new Error('import requires --language <language>');
  const slug = raw.slug;
  if (!slug) throw new Error('raw challenge is missing slug');
  const domain = args.domain || raw.domain || 'general';
  const outDir = args.out ? path.resolve(args.out) : path.join(ensureHome(home).solutions, language, slug);
  fs.mkdirSync(path.join(outDir, 'samples'), { recursive: true });
  const files = FILE_HINTS[language] || { source: 'solution.txt', paste: 'submission.txt' };
  const t = raw.template || {};
  const hasLockedSkeleton = Boolean(String(t.skeletonHead || '').trim() || String(t.skeletonTail || '').trim());
  const meta = {
    ...raw,
    language,
    domain,
    solutionDir: outDir,
    importedAt: nowIso(),
    hasLockedSkeleton,
    files,
  };
  const samples = Array.isArray(raw.samples) ? raw.samples : [];
  samples.forEach((s, i) => {
    const n = String(i + 1).padStart(2, '0');
    fs.writeFileSync(path.join(outDir, 'samples', `sample-${n}.in`), String(s.input ?? '').replace(/\r\n/g, '\n'), 'utf8');
    fs.writeFileSync(path.join(outDir, 'samples', `sample-${n}.out`), String(s.output ?? '').replace(/\r\n/g, '\n'), 'utf8');
  });
  writeJson(path.join(outDir, 'meta.json'), meta);
  fs.writeFileSync(path.join(outDir, 'statement.md'), statementMarkdown(raw, meta), 'utf8');
  print({
    ok: true, dir: outDir, metaFile: path.join(outDir, 'meta.json'),
    statementFile: path.join(outDir, 'statement.md'), sampleCount: samples.length,
    hasLockedSkeleton, files,
  });
}

function findRunItem(run, slug, language) {
  if (!run) throw new Error('no active run');
  const item = run.queue.find(i => i.slug === slug && i.language === language);
  if (!item) throw new Error(`not in active run: ${language}:${slug}`);
  return item;
}

function recordOutcome(home, args, status) {
  if (!args.slug || !args.language) throw new Error(`${status} requires --slug and --language`);
  const state = readState(home);
  const run = state.activeRun;
  const item = findRunItem(run, args.slug, args.language);
  const now = nowIso();
  item.status = status;
  item.finishedAt = now;
  if (status === 'ready') {
    item.validated = boolArg(args.validated, false);
    item.note = args.note || null;
    item.error = null;
  } else {
    item.validated = false;
    item.error = args.reason || args.note || (status === 'failed' ? 'failed' : 'skipped');
  }
  if (args.dir) item.solutionDir = path.resolve(args.dir);
  if (!item.solutionDir && status === 'ready') {
    item.solutionDir = path.join(ensureHome(home).solutions, item.language, item.slug);
  }
  run.current = null;
  run.updatedAt = now;
  run.pausedAt = null;
  if (!run.queue.some(i => i.status === 'pending' || i.status === 'in_progress')) {
    run.completedAt = now;
  }
  writeState(home, state);
  snapshot(home, run);
  appendHistory(home, {
    at: now, runId: run.id, status,
    slug: item.slug, language: item.language, title: item.title,
    domain: item.domain, difficulty: item.difficulty, score: item.score,
    url: item.url, solutionDir: item.solutionDir || null,
    validated: item.validated, note: item.note || null, error: item.error || null,
  });
  print({ ok: true, item, summary: computeSummary(run) });
}

function cmdComplete(home, args) { recordOutcome(home, args, 'ready'); }
function cmdFail(home, args) { recordOutcome(home, args, 'failed'); }
function cmdSkip(home, args) { recordOutcome(home, args, 'skipped'); }

function cmdPause(home) {
  const state = readState(home);
  const run = state.activeRun;
  if (!run) { print({ ok: false, error: 'no_active_run' }); process.exitCode = 1; return; }
  run.pausedAt = nowIso();
  run.updatedAt = run.pausedAt;
  writeState(home, state);
  snapshot(home, run);
  print({ ok: true, summary: computeSummary(run) });
}

function cmdSummary(home) {
  const run = readState(home).activeRun;
  if (!run) { print({ ok: false, error: 'no_active_run' }); process.exitCode = 1; return; }
  print({ ok: true, summary: computeSummary(run), run });
}

function cmdStatus(home) {
  const d = ensureHome(home);
  const state = readState(home);
  const history = readHistory(home);
  print({
    home: d.home, historyRecords: history.length,
    activeRun: state.activeRun ? computeSummary(state.activeRun) : null,
  });
}

function cmdHistory(home, args) {
  const limit = numberArg(args.limit, 50);
  const history = readHistory(home);
  print({ ok: true, total: history.length, records: history.slice(-limit) });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  const home = getHome();
  if (!cmd || args.help) {
    print({
      usage: 'node hr.mjs <init|plan|resume|next|import|complete|fail|skip|pause|summary|status|history> [options]',
      home,
    });
    return;
  }
  switch (cmd) {
    case 'init': cmdInit(home); break;
    case 'plan': cmdPlan(home, args); break;
    case 'resume': cmdResume(home); break;
    case 'next': cmdNext(home); break;
    case 'import': cmdImport(home, args); break;
    case 'complete': cmdComplete(home, args); break;
    case 'fail': cmdFail(home, args); break;
    case 'skip': cmdSkip(home, args); break;
    case 'pause': cmdPause(home); break;
    case 'summary': cmdSummary(home); break;
    case 'status': cmdStatus(home); break;
    case 'history': cmdHistory(home, args); break;
    default: throw new Error(`unknown command: ${cmd}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(JSON.stringify({ ok: false, error: err.message }) + '\n');
    process.exitCode = 1;
  }
}
