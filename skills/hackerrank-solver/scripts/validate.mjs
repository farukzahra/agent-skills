#!/usr/bin/env node
// Local validation for HackerRank solutions. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_TIMEOUT = 10000;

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

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}

function normalizeOutput(value) {
  return String(value ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(line => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

function truncate(s, n = 2000) {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n) + `\n...[truncated ${s.length - n} chars]` : s;
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: opts.timeout ?? DEFAULT_TIMEOUT,
    input: opts.input,
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    ok: !res.error && res.status === 0,
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error ? (res.error.code || res.error.message) : null,
    timedOut: res.error?.code === 'ETIMEDOUT',
  };
}

function findSource(dir, meta, language, args) {
  const candidates = [];
  if (args.file) candidates.push(args.file);
  if (meta.files?.source) candidates.push(meta.files.source);
  const fallback = {
    java: ['Solution.java', 'Main.java'], java8: ['Solution.java', 'Main.java'], java15: ['Solution.java', 'Main.java'],
    python: ['solution.py', 'Solution.py'], python3: ['solution.py', 'Solution.py'],
    javascript: ['solution.js', 'Solution.js'], cpp: ['solution.cpp'], cpp14: ['solution.cpp'],
    c: ['solution.c'], mysql: ['solution.sql'], sql: ['solution.sql'], oracle: ['solution.sql'], db2: ['solution.sql'], tsql: ['solution.sql'],
  }[language] || [];
  candidates.push(...fallback);
  for (const c of candidates) {
    const full = path.resolve(dir, c);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

function loadTests(dir, meta) {
  const tests = [];
  for (const [i, s] of (Array.isArray(meta.samples) ? meta.samples : []).entries()) {
    tests.push({ name: `sample-${i + 1}`, input: String(s.input ?? ''), output: String(s.output ?? '') });
  }
  const extraFile = path.join(dir, 'tests.json');
  if (fs.existsSync(extraFile)) {
    const extra = readJson(extraFile, []);
    const list = Array.isArray(extra) ? extra : (Array.isArray(extra?.tests) ? extra.tests : []);
    list.forEach((t, i) => tests.push({
      name: t.name || `extra-${i + 1}`,
      input: String(t.input ?? ''),
      output: String(t.output ?? ''),
    }));
  }
  return tests;
}

function compareOutputs(actual, expected) {
  const a = normalizeOutput(actual);
  const e = normalizeOutput(expected);
  return { match: a === e, actual: a, expected: e };
}

function runProgramTests({ source, language, tests, compileOnly, timeout, cwd, command, args }) {
  const results = [];
  let allOk = true;
  for (const t of tests) {
    const started = Date.now();
    // HackerRank's generated Algorithm templates write to the file named by OUTPUT_PATH.
    const outputFile = path.join(os.tmpdir(), `hr-out-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    fs.rmSync(outputFile, { force: true });
    const r = run(command, args, { input: t.input, timeout, cwd, env: { OUTPUT_PATH: outputFile } });
    const elapsedMs = Date.now() - started;
    if (!r.ok) {
      fs.rmSync(outputFile, { force: true });
      allOk = false;
      results.push({
        name: t.name, ok: false, ms: elapsedMs,
        error: r.timedOut ? 'timeout' : (r.error || `exit ${r.status}`),
        stderr: truncate(r.stderr),
      });
      continue;
    }
    let actualOutput = r.stdout;
    try {
      if (fs.existsSync(outputFile)) {
        const fromFile = fs.readFileSync(outputFile, 'utf8');
        if (fromFile.trim().length) actualOutput = fromFile;
      }
    } catch { /* fall back to stdout */ }
    fs.rmSync(outputFile, { force: true });
    const cmp = compareOutputs(actualOutput, t.output);
    if (!cmp.match) allOk = false;
    results.push({
      name: t.name, ok: cmp.match, ms: elapsedMs,
      ...(cmp.match ? {} : { expected: truncate(cmp.expected, 1000), actual: truncate(cmp.actual, 1000), stderr: truncate(r.stderr) }),
    });
  }
  if (!tests.length) {
    return {
      ok: compileOnly,
      language,
      phase: compileOnly ? 'compile' : 'tests',
      tests: 0,
      passed: 0,
      results: [],
      ...(compileOnly ? { warning: 'No sample tests; compile/execute check only.' } : { error: 'no_tests', hint: 'Add tests.json (array of {name?, input, output}) or run with --compile-only.' }),
    };
  }
  const passed = results.filter(r => r.ok).length;
  return { ok: allOk, language, tests: tests.length, passed, results };
}

function findJavaMainClass(sourceText, sourceFile) {
  const publicClass = sourceText.match(/\bpublic\s+(?:final\s+|abstract\s+)?class\s+([A-Za-z_$][\w$]*)/);
  if (publicClass) return publicClass[1];
  const mainIdx = sourceText.search(/\bstatic\s+void\s+main\s*\(/);
  const classRe = /\bclass\s+([A-Za-z_$][\w$]*)/g;
  let m, lastName = null;
  while ((m = classRe.exec(sourceText))) {
    if (mainIdx < 0 || m.index < mainIdx) lastName = m[1];
    else break;
  }
  if (lastName) return lastName;
  return path.basename(sourceFile, '.java') || 'Solution';
}

function validateJava({ dir, source, tests, compileOnly, timeout, args, language = 'java' }) {
  const sourceText = fs.readFileSync(source, 'utf8');
  const mainClass = findJavaMainClass(sourceText, source);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-java-'));
  const build = path.join(tmp, 'build');
  fs.mkdirSync(build, { recursive: true });
  const javaFile = path.join(tmp, `${mainClass}.java`);
  fs.writeFileSync(javaFile, sourceText, 'utf8');
  try {
    // HackerRank's "java" language is Java 7 even though local JDK may be 8+.
    const javacArgs = ['-encoding', 'UTF-8'];
    if (language === 'java') javacArgs.push('-source', '7', '-target', '7', '-Xlint:-options');
    javacArgs.push('-d', build, javaFile);
    const compile = run('javac', javacArgs, { timeout, cwd: tmp });
    if (!compile.ok) {
      return {
        ok: false, language: 'java', phase: 'compile', compileError: true,
        error: compile.error || `javac exited ${compile.status}`,
        stderr: truncate(compile.stderr), stdout: truncate(compile.stdout),
        mainClass,
      };
    }
    const result = runProgramTests({
      source, language: 'java', tests, compileOnly, timeout, cwd: tmp,
      command: 'java', args: ['-cp', build, mainClass],
    });
    return { ...result, mainClass, compileOk: true };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function validateCompiled({ dir, source, language, tests, compileOnly, timeout, compiler, compileArgs, exeName, runArgs = [] }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `hr-${language}-`));
  const exe = path.join(tmp, process.platform === 'win32' ? `${exeName}.exe` : exeName);
  try {
    const compile = run(compiler, [...compileArgs, source, '-o', exe], { timeout: Math.max(timeout, 20000), cwd: tmp });
    if (!compile.ok) {
      return {
        ok: false, language, phase: 'compile', compileError: true,
        error: compile.error || `${compiler} exited ${compile.status}`,
        stderr: truncate(compile.stderr), stdout: truncate(compile.stdout),
      };
    }
    return runProgramTests({
      source, language, tests, compileOnly, timeout, cwd: tmp,
      command: exe, args: runArgs,
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function validateSql({ dir, source, args, timeout }) {
  let fixture = args.fixture ? path.resolve(dir, args.fixture) : path.join(dir, 'fixtures.sql');
  if (!fs.existsSync(fixture)) {
    const schema = path.join(dir, 'schema.sql');
    const data = path.join(dir, 'data.sql');
    if (fs.existsSync(schema) && fs.existsSync(data)) fixture = [schema, data];
    else {
      return {
        ok: false, language: 'sql', phase: 'fixture', error: 'missing_fixture',
        hint: 'Create fixtures.sql (CREATE TABLE + a few rows) in the solution folder, or schema.sql + data.sql.',
      };
    }
  }
  const py = process.env.PYTHON || 'python';
  const helper = path.join(SCRIPT_DIR, 'sql_validate.py');
  const fixtureArgs = Array.isArray(fixture) ? fixture.flatMap(f => ['--fixture', f]) : ['--fixture', fixture];
  const res = run(py, [helper, ...fixtureArgs, '--solution', source], { timeout, cwd: dir });
  let parsed = null;
  try { parsed = JSON.parse(res.stdout.trim()); } catch { /* handled below */ }
  if (!parsed) {
    return {
      ok: false, language: 'sql', phase: 'sqlite', error: res.error || 'sqlite helper failed',
      stderr: truncate(res.stderr), stdout: truncate(res.stdout),
    };
  }
  if (!parsed.ok) {
    return {
      ok: false, language: 'sql', phase: 'sqlite', error: parsed.error,
      hint: 'SQLite smoke test failed. Fix syntax/column errors or adjust fixtures.sql.',
    };
  }
  return {
    ok: true, language: 'sql', phase: 'sqlite', mode: 'smoke',
    columns: parsed.columns, rowCount: parsed.rowCount, rowsPreview: parsed.rows,
    warning: 'Local SQLite smoke test only; HackerRank hidden data is not verified.',
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.dir) {
    process.stdout.write(JSON.stringify({
      usage: 'node validate.mjs --dir <solutionDir> [--language java|python|sql|...] [--file name] [--compile-only] [--timeout ms]',
    }, null, 2) + '\n');
    process.exitCode = args.help ? 0 : 1;
    return;
  }
  const dir = path.resolve(args.dir);
  const metaFile = path.join(dir, 'meta.json');
  let meta = {};
  if (fs.existsSync(metaFile)) meta = readJson(metaFile, {}) || {};
  const language = String(args.language || meta.language || '').toLowerCase();
  if (!language) throw new Error('language missing: pass --language or provide meta.json');
  const source = findSource(dir, meta, language, args);
  if (!source) {
    process.stdout.write(JSON.stringify({
      ok: false, language, phase: 'source', error: 'source_file_not_found',
      hint: `Expected ${meta.files?.source || 'solution source file'} in ${dir}`,
    }, null, 2) + '\n');
    process.exitCode = 1;
    return;
  }
  const tests = loadTests(dir, meta);
  const compileOnly = Boolean(args['compile-only']);
  const timeout = Number(args.timeout) > 0 ? Number(args.timeout) : DEFAULT_TIMEOUT;
  let result;
  if (language === 'java' || language === 'java8' || language === 'java15') {
    result = validateJava({ dir, source, tests, compileOnly, timeout, args, language });
  } else if (language === 'python' || language === 'python3' || language === 'pypy' || language === 'pypy3') {
    const py = process.env.PYTHON || 'python';
    result = runProgramTests({ source, language, tests, compileOnly, timeout, cwd: dir, command: py, args: [source] });
  } else if (language === 'javascript') {
    result = runProgramTests({ source, language, tests, compileOnly, timeout, cwd: dir, command: process.execPath, args: [source] });
  } else if (language === 'cpp' || language === 'cpp14') {
    result = validateCompiled({ dir, source, language, tests, compileOnly, timeout, compiler: process.env.CXX || 'g++', compileArgs: ['-std=c++17', '-O2'], exeName: 'main' });
  } else if (language === 'c') {
    result = validateCompiled({ dir, source, language, tests, compileOnly, timeout, compiler: process.env.CC || 'gcc', compileArgs: ['-std=c11', '-O2'], exeName: 'main' });
  } else if (['mysql', 'sql', 'oracle', 'db2', 'tsql'].includes(language)) {
    result = validateSql({ dir, source, args, timeout });
  } else {
    result = { ok: false, language, phase: 'unsupported', error: `unsupported language: ${language}` };
  }
  result.source = source;
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exitCode = result.ok ? 0 : 1;
}

try {
  main();
} catch (err) {
  process.stdout.write(JSON.stringify({ ok: false, error: err.message }, null, 2) + '\n');
  process.exitCode = 1;
}
