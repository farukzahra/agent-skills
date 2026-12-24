# Browser extraction snippets (`browse` MCP)

These snippets run inside the user's logged-in HackerRank tab through `tools.browse.eval` in Code Mode. Pass each function body as `expression`; the function is called as `(el, arg)` by browse.

## 1. Catalog of challenges in a domain

1. Navigate the `browse` tab to the domain page, e.g. `https://www.hackerrank.com/domains/java`.
2. Call `tools.browse.eval({ tab, expression: <snippet below>, arg: {}, timeout: 60000 })`.
3. Save `result.value` as `catalog.json` (or pass directly to `hr.mjs plan` after writing it to a temp file).

```js
async (el, arg) => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const headerTotal = () => {
    const m = (document.body.innerText || '').match(/(\d+)\/(\d+)\s+challenges solved/i);
    return m ? Number(m[2]) : null;
  };
  let last = -1, stable = 0;
  for (let i = 0; i < 40; i++) {
    window.scrollTo(0, document.body.scrollHeight);
    window.dispatchEvent(new Event('scroll'));
    await sleep(700);
    const n = document.querySelectorAll('a[href*="/challenges/"]').length;
    const total = headerTotal();
    if (n === last) stable++; else stable = 0;
    last = n;
    if ((total && n >= total) || stable >= 3) break;
  }
  window.scrollTo(0, 0);
  const seen = new Map();
  for (const a of document.querySelectorAll('a[href*="/challenges/"]')) {
    const slug = (a.href.match(/\/challenges\/([^/?#]+)/) || [])[1];
    if (!slug) continue;
    const titleEl = a.querySelector('.challengecard-title');
    const title = (titleEl?.childNodes[0]?.textContent || titleEl?.innerText?.split('\n')[0] || '').trim();
    const difficulty = (a.querySelector('.difficulty')?.innerText || '').trim();
    const score = Number((a.querySelector('.max-score')?.innerText || '').match(/\d+/)?.[0] || 0);
    const cta = (a.querySelector('.challenge-submit-btn .ui-text')?.innerText || '').trim();
    const solved = /^solved$/i.test(cta);
    if (!seen.has(slug)) {
      seen.set(slug, {
        slug,
        title: title || slug,
        url: 'https://www.hackerrank.com/challenges/' + slug + '/problem',
        difficulty,
        score,
        solved,
        cta,
      });
    }
  }
  return {
    header: ((document.body.innerText || '').match(/\d+\/\d+\s+challenges solved/i) || [])[0] || null,
    total: headerTotal(),
    count: seen.size,
    challenges: [...seen.values()],
  };
}
```

`cta` is `Solved`, `Solve Challenge`, or `Try Again`. Only `Solved` means done; `Try Again` is unsolved.

## 2. Challenge detail (statement, samples, editor templates)

Do this after `hr.mjs next` marks an exercise `in_progress`. It fetches the same server-rendered HTML with the existing Chrome session and extracts the `<script type="application/json" id="initialData">` payload.

Call:

```js
tools.browse.eval({
  tab,
  expression: `<snippet below>`,
  arg: { slug: item.slug, language: item.language, domain: item.domain },
  timeout: 30000,
})
```

```js
async (el, arg) => {
  const wanted = String(arg?.language || 'java').toLowerCase();
  const alias = { sql: 'mysql', python: 'python3', cpp: 'cpp14', 'c++': 'cpp14', js: 'javascript' };
  const normalizeLang = l => {
    const s = String(l || '').toLowerCase();
    return alias[s] || s;
  };
  const requested = normalizeLang(wanted);
  const slug = arg?.slug || (location.pathname.match(/\/challenges\/([^/]+)/) || [])[1];
  if (!slug) throw new Error('slug missing');
  const res = await fetch(location.origin + '/challenges/' + slug + '/problem', { credentials: 'include' });
  const html = await res.text();
  const match = html.match(/<script type="application\/json" id="initialData">\s*([\s\S]*?)\s*<\/script>/);
  if (!match) throw new Error('initialData not found (login/session or page layout changed)');
  const data = JSON.parse(decodeURIComponent(match[1].trim()));
  const challengeMap = data?.community?.challenges?.challenge || {};
  const key = Object.keys(challengeMap).find(k => k.endsWith('/' + slug) || k.includes(slug));
  if (!key) throw new Error('challenge not found in initialData: ' + slug);
  const d = challengeMap[key].detail || {};
  const supported = Array.isArray(d.languages) ? d.languages : String(d.languages || '').split(',').filter(Boolean);
  const pickLang = () => {
    if (requested && supported.map(normalizeLang).includes(requested)) return requested;
    if (requested === 'mysql' && supported.includes('mysql')) return 'mysql';
    if (requested && supported.includes(wanted)) return wanted;
    if (supported.includes('java')) return 'java';
    if (d.default_language) return d.default_language;
    if (supported.includes('python3')) return 'python3';
    return supported[0] || requested || 'java';
  };
  const language = pickLang();
  const field = (suffix) => d[language + suffix] ?? d[requested + suffix] ?? '';
  const template = {
    head: field('_template_head') || '',
    stub: field('_template') || '',
    tail: field('_template_tail') || '',
    skeletonHead: field('_skeliton_head') || '',
    skeletonTail: field('_skeliton_tail') || '',
  };
  const body = new DOMParser().parseFromString(d.body_html || '', 'text/html');
  const inputs = [...body.querySelectorAll('.challenge_sample_input')];
  const outputs = [...body.querySelectorAll('.challenge_sample_output')];
  const samples = inputs.map((el, i) => ({
    input: ((el.querySelector('.challenge_sample_input_body pre code') || el.querySelector('pre code') || el).textContent || '').replace(/\r\n/g, '\n').replace(/\n+$/, ''),
    output: ((outputs[i]?.querySelector('.challenge_sample_output_body pre code') || outputs[i]?.querySelector('pre code') || outputs[i])?.textContent || '').replace(/\r\n/g, '\n').replace(/\n+$/, ''),
  }));
  const images = [...body.querySelectorAll('img')].map(img => ({ src: img.getAttribute('src') || '', alt: img.getAttribute('alt') || '' })).filter(x => x.src);
  return {
    slug: d.slug || slug,
    name: d.name || slug,
    url: location.origin + '/challenges/' + (d.slug || slug) + '/problem',
    domain: arg?.domain || null,
    language,
    requestedLanguage: wanted,
    availableLanguages: supported,
    defaultLanguage: d.default_language || null,
    kind: d.kind || null,
    difficulty: d.difficulty_name || null,
    score: Number(d.max_score || 0),
    solved: d.solved === true || d.solved === 'true',
    attempted: d.attempted === true || d.attempted === 'true',
    statement: d.problem_statement || '',
    inputFormat: d.input_format || '',
    outputFormat: d.output_format || '',
    constraints: d.constraints || '',
    samples,
    images,
    template,
    hasLockedSkeleton: Boolean(String(template.skeletonHead).trim() || String(template.skeletonTail).trim()),
  };
}
```

Notes:

- If `availableLanguages` does not include the requested language, `hr.mjs import` still uses the returned `language` (the extractor falls back to Java/default). Tell the user or skip the exercise instead of solving in the wrong language.
- `samples` is parsed from `body_html`; sample code blocks are inside `<pre><code>`.
- `images` contains schema images (SQL statements often describe tables only in an image). Download and read them if the statement text is insufficient.
- For Java, `hasLockedSkeleton` means the editor locks `skeletonHead`/`skeletonTail`; the user answer goes between them.
