// After `astro build`: turn every built page into short text passages for the "問 K 喵" assistant.
// Writes dist/ask-corpus.json: [{ id, lang, url, title, section, text }]. The assistant service on the lab's
// DGX Spark downloads it from the live site and answers only from these passages, citing their URLs.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f === 'index.html') files.push(p);
  }
})(DIST);

const decode = (s) => s
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
/** Drop every element hidden from assistive tech, nested children included (a regex stopped at the first closing
    tag and let the rest through: the clay loader's 正在捏黏土… ended up in the corpus). */
function dropHidden(html) {
  const open = /<([a-z][\w-]*)\b[^>]*\baria-hidden="true"[^>]*>/gi;
  let m;
  while ((m = open.exec(html))) {
    const tag = m[1].toLowerCase(), re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    re.lastIndex = m.index + m[0].length;
    let depth = 1, t, end = html.length;
    while (depth && (t = re.exec(html))) { if (t[1]) depth--; else if (!t[0].endsWith('/>')) depth++; if (!depth) end = t.index + t[0].length; }
    html = html.slice(0, m.index) + ' ' + html.slice(end);
    open.lastIndex = m.index;
  }
  return html;
}
// buttons are controls (換成黏土公仔, 複製引用), not content
// the co-author list is buttons (they light the map) whose text is content: "Mi-Hsiu Chiang ×5"
const keepWho = (html) => html.replace(/<button\b([^>]*\bdata-who="[^"]*"[^>]*)>([\s\S]*?)<\/button>/gi, '<span$1>$2</span>');
const text = (html) => decode(dropHidden(keepWho(html)
  .replace(/<(script|style|noscript|svg|template|button)\b[\s\S]*?<\/\1>/gi, ' '))
  .replace(/<br\s*\/?>|<\/(p|li|h[1-6]|dd|dt|tr|section|div)>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .replace(/[ \t ]+/g, ' ').replace(/ *\n[ \n]*/g, '\n').trim();

const out = [];
for (const f of files) {
  const rel = relative(DIST, f).split(sep).join('/');
  const url = '/' + rel.replace(/index\.html$/, '');
  if (!/^\/(zh-tw|en)\//.test(url)) continue;
  const html = readFileSync(f, 'utf8');
  if (/<meta name="robots" content="noindex/i.test(html)) continue;
  const lang = url.startsWith('/en/') ? 'en' : 'zh-tw';
  const title = decode((html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim());
  let main = html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ?? '';
  // label the author line: the model invented Chinese names for co-authors the site only names in English
  // and spell out the asterisk: it read the corresponding-author mark as belonging to the wrong name
  main = main.replace(/<p class="authors"[^>]*>[\s\S]*?<\/p>/gi, (m) => m
    .replace(/^<p[^>]*>/, (o) => o + (lang === 'en' ? 'Authors: ' : '作者（網站只有英文名，照原文寫）：'))
    .replace(/\*/g, lang === 'en' ? ' (corresponding author)' : '（通訊作者）'));
  // history entries: the person before the entry ("江昀澄：完成碩士論文〈…〉"). Listed after it, the model joined each name
  // to the next entry's title and swapped two theses (R78)
  main = main.replace(/(<p class="txt"[^>]*>)((?:(?!<\/p>)[\s\S])*?)<\/p>\s*<p class="who"[^>]*>((?:(?!<\/p>)[\s\S])*?)<\/p>/gi, (_, o, txt, who) => `${o}${who}${lang === 'en' ? ': ' : '：'}${txt}</p>`);
  // the join roadmap: each department rule names its stage ("Dept. rule (M1 · Spring)"). A rule fell at the start of the
  // next stage's passage and was read as belonging to that semester (R79)
  main = main.replace(/<li\b[^>]*>[\s\S]*?<\/li>/gi, (li) => { const when = text(li.match(/<p class="when"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? ''); return when ? li.replace(/(<p class="rule"[^>]*><b[^>]*>)([\s\S]*?)<\/b>/i, (_, o, b) => `${o}${b}（${when}）</b>`) : li; });
  // one passage per h2 section (h1 + intro is the first); long sections are cut at ~700 characters on a line break
  const parts = main.split(/(?=<h[12]\b)/i);
  const first = out.length;
  const h1 = text(main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '');
  for (let part of parts) {
    // each FAQ answer is its own passage under its question, so "收幾位" finds that answer and not the whole FAQ block
    const faqId = part.match(/<h2\b[^>]*\bid="([^"]+)"/i)?.[1];
    part = part.replace(/<section class="qa"[^>]*>([\s\S]*?)<\/section>/gi, (_, qa) => {
      const q = text(qa.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? '');
      out.push({ id: out.length, lang, url: faqId ? `${url}#${faqId}` : url, title, section: q, text: text(qa) });
      return ' ';
    });
    const head = text(part.match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i)?.[1] ?? '');
    const id = part.match(/<h[12]\b[^>]*\bid="([^"]+)"/i)?.[1] ?? part.match(/<section\b[^>]*\bid="([^"]+)"/i)?.[1];
    const body = text(part);
    if (body.length < 8) continue;
    let buf = '';
    const flush = () => { if (buf.trim().length >= 8) out.push({ id: out.length, lang, url: id ? `${url}#${id}` : url, title, section: head, text: buf.trim() }); buf = ''; };
    for (const line of body.split('\n')) { if (buf.length + line.length > 700) flush(); buf += line + '\n'; }
    flush();
  }
  // the footer (address, phone, office) is on every page but outside <main>: one passage per language, on the home page
  if (url === '/zh-tw/' || url === '/en/') {
    const foot = text(html.match(/<footer\b[\s\S]*?<\/footer>/i)?.[0] ?? '');
    const contact = foot.slice(Math.max(0, foot.search(/聯絡|Contact/))).replace(/©[\s\S]*$/, '').trim();
    // the lab's name in both languages: the Chinese home page never shows the English one, and the model made one up (R77)
    const lab = readFileSync(new URL('../src/data/lab.ts', import.meta.url), 'utf8');
    const nm = lab.match(/name: \{ zh: '([^']+)', en: '([^']+)' \}/), dp = lab.match(/dept: \{ zh: '([^']+)', en: '([^']+)' \}/);
    if (nm && dp) out.push({ id: out.length, lang, url, title, section: lang === 'en' ? 'Lab name' : '實驗室名稱', text: lang === 'en' ? `${nm[2]} (IFA Lab), Chinese name ${nm[1]}, ${dp[2]}.` : `${nm[1]}（IFA Lab），英文全名 ${nm[2]}，${dp[1]}。` });
    if (contact) out.push({ id: out.length, lang, url: `${url}#contact`, title, section: lang === 'en' ? 'Contact: address, phone, email' : '聯絡方式：地址、電話、信箱', text: contact });
  }
  if (/\/members\/[^/]+\/$/.test(url) && h1) {
    const who = out.slice(first).find((p) => p.section === h1);
    const line = who?.text.split('\n').join(' · ');
    if (line) for (const p of out.slice(first)) if (p !== who && p.section) p.text = `（${line}）\n${p.text}`;
  }
}
writeFileSync(join(DIST, 'ask-corpus.json'), JSON.stringify(out));
const kb = statSync(join(DIST, 'ask-corpus.json')).size / 1024;
console.log(`✓ 問答語料：${out.length} 段，${kb.toFixed(0)} KB`);
