// The site's Worker: serves the static build, plus POST /api/ask for the "問 K 喵" assistant.
// Retrieval runs here, over dist/ask-corpus.json (the site's own text, built with the pages), so answers always
// match what is deployed. The question and the best passages go to the lab's DGX Spark (ifa-ask-proxy → tunnel),
// which writes the answer with a local model. If the Spark is busy, asleep or unreachable, the reply still carries
// the matching passages and links, so a visitor always gets something useful.

import { offTopic } from './offtopic';
import { SYS } from './prompt';
import pubs from '../src/data/publications.json';
import theses from '../src/data/theses.json';
import grants from '../src/data/grants.json';

interface Passage { id: number; lang: 'zh-tw' | 'en'; url: string; title: string; section: string; text: string }
interface Env {
  ASSETS: { fetch: typeof fetch };
  ASK?: { fetch: typeof fetch };
  ASK_LIMIT?: { limit: (o: { key: string }) => Promise<{ success: boolean }> };
  /** Workers AI: answers when the Spark has no model running */
  AI?: { run: (model: string, input: unknown) => Promise<unknown> };
  /** per-day count of Workers AI answers (key n:YYYY-MM-DD), so the fallback stays inside the free daily allocation */
  ASK_DAY?: { get: (k: string) => Promise<string | null>; put: (k: string, v: string, o?: { expirationTtl?: number }) => Promise<void> };
}

type Index = { ps: Passage[]; docs: Map<string, number>[]; lens: number[]; df: Map<string, number>; avg: number };
let cached: Promise<Index> | null = null;

// Function words carry no topic. Most passages are Chinese, so English words are rare corpus-wide and even "i" or
// "do" would get a high idf and outrank the word the visitor actually asked about.
const STOP = new Set('a an and are as at be but by can could do does for from had has have how i if in is it its me my of on or our so than that the their them then there these they this to was we were what when where which who why will with would you your'.split(' '));

const TERMS: [RegExp, string][] = [
  [/處分效[果應]/, 'disposition'], [/動能/, 'momentum'], [/隨機優勢|隨機支配/, 'stochastic dominance'], [/波動/, 'volatility'],
  [/選擇權/, 'option'], [/放空|賣空/, 'short seller'], [/流動性/, 'liquidity'], [/違約/, 'default'], [/情緒/, 'sentiment'],
  [/共同基金|基金/, 'fund'], [/期貨/, 'futures'], [/定價/, 'pricing'], [/死亡率|長壽/, 'mortality'], [/碳|排放權/, 'emission'],
  [/資安|網路安全/, 'cybersecurity'], [/財報/, 'financial report'], [/借貸|P2P/i, 'p2p lending'],
  // a topic named more broadly than the page words it: 保險 is the 壽險／年金 longevity-risk paper, insurance its "insurers"
  [/保險|壽險|年金|保單/, '壽險 年金 長壽風險 mortality longevity insurers annuity'], [/\binsur\w*|\bannuit\w*|\blongevity\b/i, 'insurers annuity longevity mortality 壽險'],
  // every topic in both languages: a word on either side brings the page words of both (R71: "climate" in English found nothing)
  [/加密貨幣|比特幣|區塊鏈|\b(crypto\w*|bitcoin|blockchain)\b/i, 'crypto bitcoin blockchain 加密貨幣'],
  [/氣候|環境|排放|碳|綠色|\b(climate|environment\w*|emissions?|carbon|green|eua)\b/i, 'emission carbon eua allowance esg 碳 排放權'],
  [/銀行|金控|\bbanks?\b|\bbanking\b/i, 'bank mega 兆豐 銀行'],
  [/台股|台灣股市|臺灣股市|\btaiwan(?:ese)? (?:stock|equit)/i, 'taiwan 台股 台灣股市'],
  [/風險管理|\brisk management\b/i, 'risk 風險'],
  [/綠色|永續|\b(green|sustainab\w*)\b/i, 'emission carbon eua allowance esg 碳 排放權'],
  [/薪水|薪資|津貼|助學金|領錢|有錢|\b(paid|pay|salary|stipend|money|funding|funded|scholarship)\b/i, 'funding ta nstc project 助學金 助教 國科會'],
  [/\b(bank\w*|worked at|career|background|industry experience)\b/i, 'yuanta hontai experience 元大 宏泰 經歷'],
  [/創始|創立|創辦|\b(found(?:ing|er|ers|ed)|first members?)\b/i, 'founding 創始成員 成立'],
];

/** Latin words plus CJK characters and character bigrams. */
function grams(s: string): string[] {
  s = s.toLowerCase();
  // English: drop a plural or -ing/-ed ending so "internship" meets "internships" (a light stemmer is enough here)
  const out: string[] = (s.match(/[a-z0-9][a-z0-9.+#-]*/g) ?? []).filter((w) => !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/(ies|es|s|ing|ed)$/, (m) => (m === 'ies' ? 'y' : '')) : w));
  for (const run of s.match(/[㐀-鿿]+/g) ?? []) {
    const cs = [...run];
    out.push(...cs);
    for (let i = 0; i < cs.length - 1; i++) out.push(cs[i] + cs[i + 1]);
  }
  return out;
}
const count = (ts: string[]) => { const m = new Map<string, number>(); for (const t of ts) m.set(t, (m.get(t) ?? 0) + 1); return m; };

async function loadIndex(env: Env, origin: string): Promise<Index> {
  const r = await env.ASSETS.fetch(new Request(`${origin}/ask-corpus.json`));
  const ps = (await r.json()) as Passage[];
  // the section heading counts three times: it names the topic, while long sections would otherwise drown it
  const docs = ps.map((p) => count(grams(`${p.section} ${p.section} ${p.section} ${p.text}`)));
  const lens = docs.map((d) => [...d.values()].reduce((a, b) => a + b, 0));
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  return { ps, docs, lens, df, avg: lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length) };
}

// the site's structured data (built with the pages, the same file the Spark's query tools read): courses and members'
// Chinese names for the fixed answers below
type Bi = { zh: string; en: string };
type Facts = { courses: { level: string; code: string; name: Bi; note: Bi }[]; members: { id: string; name: Bi }[] };
let factsP: Promise<Facts> | null = null;
const loadFacts = (env: Env, origin: string) => (factsP ??= env.ASSETS.fetch(new Request(`${origin}/ask-facts.json`)).then((r) => r.json() as Promise<Facts>).catch((e) => { factsP = null; throw e; }));

/** A question that asks two things (研究什麼？怎麼申請？ / what … and how …) is searched part by part and the
 *  results interleaved, so the second part is not crowded out by passages matching the first. */
function search(ix: Index, q: string, lang: string, k = 5): Passage[] {
  const raw = q.split(/[？?；;]+|\band (?=how|what|where|when|who|which|can|do)|，(?=要|怎|有沒有|可以|那)/i).map((s) => s.trim()).filter((s) => s.length >= 2);
  // a short follow-up (刊在哪？ / Which journals?) is about the first part, not a topic of its own: searched alone,
  // 刊在哪 found 學長姐畢業後去哪裡
  const parts: string[] = [];
  for (const s of raw) if (parts.length && [...s].length < (/[a-z]/i.test(s) ? 16 : 5)) parts[parts.length - 1] += ` ${s}`; else parts.push(s);
  if (parts.length < 2) return searchOne(ix, q, lang, k);
  const lists = parts.slice(0, 3).map((p) => searchOne(ix, p, lang, 3));
  const out: Passage[] = [], seen = new Set<string>();
  for (let r = 0; r < 3; r++) for (const l of lists) {
    const p = l[r];
    if (p && !seen.has(p.url + p.section) && out.length < k + 1) { seen.add(p.url + p.section); out.push(p); }
  }
  return out;
}

/** BM25 over the passages, preferring the visitor's language; one passage per page section. */
function searchOne(ix: Index, q: string, lang: string, k = 5): Passage[] {
  // short forms people type for the headings the site uses
  let qn = q.replace(/碩論/g, '碩士論文').toLowerCase();
  // how people ask to join: the site answers under 加入 / 寄信 and "join" / "email"
  if (/申請|報名|考進|進實驗室|進 ?lab/.test(qn)) qn += ' 加入 寄信';
  // what happened in a given year: the history page has a section per year (2025: 2 awards 1 grant 2 theses)
  const yr = qn.match(/\b(20[12]\d)\b|(20[12]\d)\s*年/);
  if (yr && /publish|paper|did|do |happen|做了|做過|發表|成果|有什麼|哪些/.test(qn) && !/工作論文|期刊|計畫|碩士論文|working paper|journal|grant|nstc|thes[ie]s/.test(qn)) qn += ` ${yr[1] ?? yr[2]} history 沿革`;
  // what other members / alumni work on: the join page lists every thesis under 學長姐做過的題目
  if (/其他成員|學長姐|學長|學姐|大家|成員們|其他人/.test(qn) && /研究|題目|做什麼|做哪|碩士論文|論文/.test(qn)) qn += ' 學長姐做過的題目 學長姐 題目';
  // 財務 and 金融 are used for the same thing (the FAQ says 對金融有興趣很好，沒有也沒關係)
  if (qn.includes('財務') && !qn.includes('金融')) qn += ' 金融';
  // "I didn't study X, can I…": the answer is the FAQ on who the lab is for, not the one on undergraduates
  if (/不是讀|沒學過|沒修過|沒有.{0,4}背景|非本科|跨領域|轉領域/.test(qn)) qn += ' 適合 什麼樣 學生 沒關係';
  if (/\b(background|not from|never studied|no experience|didn't study)\b/.test(qn)) qn += ' who is ifa lab for';
  if (/\b(apply|applying|application|admission|get in)\b/.test(qn)) qn += ' join email';
  // Chinese names for methods the papers write in English or under another Chinese name: 圖神經網路 never met the
  // SeqTAG pages, which say 圖卷積 and "graph"
  if (/圖神經|圖網路|圖模型|\bgnn\b/.test(qn)) qn += ' 圖卷積 因果圖 graph';
  if (/語言模型|\bllm\b|\bgpt\b/.test(qn)) qn += ' llm 生成式';
  if (/深度學習|神經網路/.test(qn)) qn += ' 深度 機器學習 lstm gru';
  // paper titles and abstracts are English: a Chinese finance term also searches for the English one
  for (const [re, en] of TERMS) if (re.test(qn)) qn += ` ${en}`;
  // how to work with the lab: the collaboration page, not the join steps that also say "寄信"
  if (/產學|合作|企業|公司/.test(qn)) qn += ' 產學合作 合作 兆豐';
  if (/\b(collaborat\w*|partner\w*|compan\w*|industry)\b/.test(qn)) qn += ' collaboration industry';
  // does the question name a member? then their pages lead; otherwise the lab's own pages do
  const named = ix.ps.some((p) => { const w = p.title.split(/\s*[｜|]\s*/)[0].toLowerCase(); return p.url.includes('/members/') && w.length >= 2 && !w.startsWith('ifa lab') && qn.includes(w); });
  const qs = count(grams(qn));
  const rare = [...qs.keys()].filter((t) => /^[a-z]/.test(t) && t.length >= 2 && (ix.df.get(t) ?? 0) > 0 && (ix.df.get(t) ?? 0) / ix.ps.length < 0.08);
  const scored: [number, number][] = [];
  ix.docs.forEach((d, i) => {
    let s = 0;
    for (const t of qs.keys()) {
      const f = d.get(t);
      if (!f) continue;
      const n = ix.df.get(t) ?? 0;
      const idf = Math.log(1 + (ix.ps.length - n + 0.5) / (n + 0.5));
      // a Chinese question is mostly single characters (實 驗 室 有 做 過…) that every page has; together they outweighed
      // the one word that mattered ("ESG"), and the ESG paper never came back. Single characters count a third,
      // a Latin word or acronym counts double.
      const w = /^[a-z0-9]/.test(t) ? 2 : t.length === 1 ? 0.33 : 1;
      s += (w * idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * ix.lens[i]) / ix.avg));
    }
    // the question names this section's heading (碩士論文, 經歷, thesis…): that section answers it, however long it is
    // (length normalisation had put a 505-character 碩士論文 below a short 論文 list that marks the same work 工作論文)
    const sec = ix.ps[i].section.toLowerCase();
    if (s > 0 && sec.length >= 2 && (qn.includes(sec) || sec.split(/[\s'’?？]+/).some((w) => w.length >= 5 && !/^(finance|financial|research|papers?|studies|study|analytics|intelligent)$/.test(w) && qn.includes(w)))) s *= 1.6;
    // the question names a person: their own page comes before other members' sections on the same topic
    const who = ix.ps[i].title.split(/\s*[｜|]\s*/)[0].toLowerCase();
    if (s > 0 && who.length >= 2 && !who.startsWith('ifa lab') && qn.includes(who)) s *= 1.5;
    if (s > 0 && !named && ix.ps[i].url.includes('/members/')) s *= 0.6;
    // a rare English word or acronym in the question (ESG, LLM, GNN) is what the question is about: pages that have it lead
    if (s > 0 && rare.some((t) => d.has(t))) s *= 2.5;
    if (s > 0) scored.push([ix.ps[i].lang === lang ? s : s * 0.5, i]);
  });
  scored.sort((a, b) => b[0] - a[0]);
  const out: Passage[] = [], seen = new Set<string>(), perSection = new Map<string, number>();
  for (const [, i] of scored) {
    const p = ix.ps[i];
    if (p.lang !== lang || seen.has(p.url + p.section)) continue;
    seen.add(p.url + p.section);
    // at most two pages' copy of the same heading (Research interests ×5 crowded out the join steps)
    const h = p.section.toLowerCase(), n = perSection.get(h) ?? 0;
    if (n >= 2) continue;
    perSection.set(h, n + 1);
    // a long section is stored in pieces; hand over the whole section, not only the piece that matched
    const whole = ix.ps.filter((o) => o.url === p.url && o.section === p.section).map((o) => o.text).join('\n');
    out.push({ ...p, text: whole.slice(0, 1400) });
    if (out.length >= k) break;
  }
  return out;
}

// Gemma 4 26B (MoE, 4B active): the cheapest capable chat model in the catalog (qwen3-30b-a3b was retired 2026-11-20).
// The reply reports the neurons it used; the day's total is kept in KV and the fallback stops at 9,000, under the
// free 10,000 neurons a day (reset 00:00 UTC), so it never costs money. A typical question uses about 35.
const CF_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const CF_NEURONS_PER_DAY = 9000;

async function cloudAnswer(env: Env, q: string, lang: 'zh-tw' | 'en', hits: Passage[]): Promise<string> {
  if (!env.AI || !env.ASK_DAY) return '';
  const key = `n:${new Date().toISOString().slice(0, 10)}`;
  const used = Number((await env.ASK_DAY.get(key)) ?? 0);
  if (used >= CF_NEURONS_PER_DAY) return '';
  const ctx = hits.map((p, i) => `[${i + 1}] ${p.title} › ${p.section}\n${p.text}`).join('\n\n') || '（沒有找到相關資料）';
  try {
    const out = (await env.AI.run(CF_MODEL, {
      messages: [
        { role: 'system', content: SYS[lang] + (lang === 'zh-tw' ? '\n\n網站資料：\n' : '\n\nSite passages:\n') + ctx },
        { role: 'user', content: q },
      ],
      max_tokens: 700,
      temperature: 0.3,
      // Gemma 4 thinks first by default and spends the whole budget on it; answer directly
      chat_template_kwargs: { enable_thinking: false },
    })) as { response?: string; choices?: { message?: { content?: string } }[]; usage?: { neurons?: number } };
    // count what was spent even when the answer comes back empty; a missing figure counts as a long question
    await env.ASK_DAY.put(key, String(used + (out.usage?.neurons ?? 60)), { expirationTtl: 172800 });
    const text = out.response ?? out.choices?.[0]?.message?.content ?? '';
    if (!text) console.log('workers ai empty', JSON.stringify(out).slice(0, 400));
    return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  } catch (e) {
    console.log('workers ai error', String(e));
    return '';
  }
}

/** Citations the chat can link: "[3, 4]" becomes "[3][4]", and a number with no source behind it is dropped
 *  (a refusal once ended in a bare "[3, 4]"). */
function cite(answer: string, n: number): string {
  return answer
    // the reader never saw any "passages": they saw pages
    // 「網站上沒有提到 X，因此無法比較。我在網站上找不到…」 says it twice: keep the first-person sentence
    .replace(/網站上?(?:沒有|並沒有|未)(?:提到|寫|說明|提供)[^。]*。\s*(?=我在網站上找不到)/, '')
    .replace(/(?:The website|The site) does not (?:say|mention|state|provide)[^.]*\.\s*(?=I couldn['’]t find)/, '')
    // "The website does not say whether…. I couldn't find…" says the same thing twice: keep the first-person one
    // a third-person "the site does not say…" in English: first person, as the prompt asks
    .replace(/(?:The website|The site) does not (?:say|mention|state|specify) whether ([^.]*)\./g, (_, w: string) => `I couldn't find anything on the site about whether ${w}.`)
    .replace(/(?:The website|The site) does not (?:say|mention|state|specify) that ([^.]*)\./g, (_, w: string) => `I couldn't find anything on the site saying that ${w}.`)
    .replace(/(?:The website|The site) does not (?:say|mention|state|specify)\b(?:Prof\.|Dr\.|[^.])*\./g, "I couldn't find that on the site.")
    // R74: an unsourced reassurance tacked on ("The lab supports students in building these skills…", 「實驗室會協助你…」)
    .replace(/\s*The lab (?:supports|helps|will help|will support) (?:students|you)\b[^.,]*(?:skills|abilities)[^.,]*,\s*and you /gi, ' You ')
    .replace(/\s*The lab (?:supports|helps|will help|will support) (?:students|you)\b[^.]*(?:skills|abilities)[^.]*\./gi, '')
    .replace(/實驗室(?:會|也會|可以)(?:協助|幫助|幫)你[^。]*(?:能力|技能|經驗)[^。]*。/g, '')
    // R77: a count padded with sentences that only say the list is the list ("Each entry… no additional papers…", "Therefore, there are six…")
    .replace(/\s+(?:Each (?:entry|paper|item|one)[^.]*|There (?:are|is) no (?:additional|other|indication)[^.]*|Therefore, there (?:are|is)[^.]*)\./g, '')
    .replace(/(?<=。)\s*因此[^。]*共有[^。]*。/g, '')
    .replace(/\s+This (?:information|number|list) is (?:listed|shown|found|available|given|stated)[^.]*\./g, '')
    .replace(/,?\s+as (?:stated|listed|shown|mentioned|noted) (?:in|on|under) (?:the )?[^.]*?(?:section|page|website|site)\b[^.]*(?=\.)/g, '')
    // and say it once: a second "I couldn't find…" sentence repeats the first
    .replace(/(I couldn['’]t find[^.]*\.)((?:\s+[^.]*\.)*?)\s+I couldn['’]t find[^.]*\./, '$1$2')
    .replace(/(?:The website|The site) does not (?:say|mention|state|specify)[^.]*\.\s*(?=I couldn['’]t find)/, '')
    // the textbook half of the disposition effect ("…and holding losing ones"), which no Finding row on this site states
    .replace(/,? and (?:hold(?:ing)?|keep(?:ing)?) (?:onto |on to )?(?:their )?los(?:ing|ers)(?: ones| positions)?(?: too long)?/gi, '')
    .replace(/\b(P|p)assage(s?)\b/g, (_, c: string, pl: string) => `${c === 'P' ? 'P' : 'p'}age${pl}`)
    .replace(/\[(\d+(?:\s*[,，、]\s*\d+)+)\]/g, (_, list: string) => list.split(/\s*[,，、]\s*/).map((k) => `[${k}]`).join(''))
    .replace(/\s*\[(\d+)\]/g, (m, k: string) => (+k >= 1 && +k <= n ? m : ''))
    // jury 28: 「三步 [1]：…」 read as 「三步 1」: a mark just before a colon goes to the end of what the colon introduces
    .replace(/\s*((?:\[\d+\])+)\s*([：:])(\s*\n)?([^。\n]*?)\s*(。|\n|$)/g, (_, m: string, c: string, nl: string | undefined, body: string, end: string) => `${c}${nl ?? ''}${body} ${m}${end}`)
    // the same source twice in a row ("[1][1]", once shown as "1, 1") reads as a glitch
    .replace(/\[(\d+)\](?:\s*\[\1\])+/g, '[$1]')
    // a space between Chinese and Latin letters or digits ("由Chao-Jung Chen" → "由 Chao-Jung Chen"); models skip it despite the prompt
    .replace(/([一-鿿])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9%])([一-鿿])/g, '$1 $2')
    .trim();
}

/** The model still made up Chinese names for co-authors the site names only in English ("陳昭仲（Chao-Jung Chen）")
 *  despite the prompt. A Chinese name beside an English one stays only if the passages contain it; otherwise the
 *  English name, as written in the data, is all that is left. */
function realNames(answer: string, passages: { text: string }[]): string {
  const seen = (zh: string) => passages.some((p) => p.text.includes(zh));
  const en = String.raw`[A-Z][A-Za-z.'\-]+(?:\s+[A-Z][A-Za-z.'\-]+)+`;
  return answer
    // up to four characters before the bracket: a leading 和／與／及／跟／由 is the sentence, not the name
    .replace(new RegExp(String.raw`([一-鿿]{2,4})\s*[（(]\s*(${en})\s*[）)]`, 'g'), (m, run: string, name: string) => {
      const lead = run.length > 2 && /^[和與及跟由是、]/.test(run) ? run[0] : '';
      return seen(run.slice(lead.length)) ? m : lead + name;
    })
    .replace(new RegExp(String.raw`(${en})\s*[（(]\s*([一-鿿]{2,4})\s*[）)]`, 'g'), (m, name: string, zh: string) => (seen(zh) ? m : name));
}

// R88: the model also wrote the made-up Chinese name with no English beside it (「邱信瑜老師與陳昭儒、朱雅菁共同發表」 for
// Chao-Jung Chen and Ya-Ching Chu). For a co-author the answer leaves out, a three-character name starting with a
// surname that romanises to theirs, standing as a name in a list, and found nowhere on the site, is put back in English.
const SURNAME: Record<string, string> = {
  Chen: '陳程', Chu: '朱褚祝', Chiu: '邱', Lin: '林', Huang: '黃', Tsai: '蔡', Chiang: '江蔣', Yeh: '葉', Hsu: '許徐', Wang: '王', Kuo: '郭',
  Chou: '周鄒', Shen: '沈', Yueh: '岳', Chang: '張', Hsieh: '謝', Xie: '謝', Wu: '吳', Tseng: '曾', Liu: '劉', Hou: '侯', Li: '李', Lee: '李',
  Cheng: '鄭程', Yang: '楊', Kao: '高', Ho: '何', Hung: '洪', Lu: '呂盧陸', Su: '蘇', Chao: '趙', Sun: '孫', Ma: '馬', Hu: '胡',
};
function enNamesBack(answer: string, authors: string[], known: (zh: string) => boolean): string {
  for (const en of authors) {
    if (answer.includes(en)) continue;
    const chars = SURNAME[en.split(/\s+/).pop() ?? ''];
    if (!chars) continue;
    const re = new RegExp(String.raw`(^|[、，,和與及跟由是：:「\s])([${chars}][一-鿿]{2})(?=[、，,和與及跟等共老教」。\s（(]|$)`);
    const m = answer.match(re);
    if (m && !known(m[2])) answer = answer.replace(re, `$1${en}`);
  }
  return answer;
}

const json = (o: unknown, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });

// jury 19: 「How do I apply, and how many asset pricing papers are there?」 answered only the count: the data routes
// return on the first thing they recognise. A question that asks two or three separate things is asked part by part;
// when every part has a fixed answer from the data they are joined, otherwise the whole question goes on as before.
// The inner calls carry a per-instance token so they skip the rate limit (an outside caller cannot forge it).
let PART = ''; // made on the first request: random values are not allowed at a Worker's global scope
function splitAsk(q: string): string[] | null {
  const en = /[a-z]{3}/i.test(q) && !/[\u3400-\u9fff]/.test(q);
  const raw = en
    ? q.split(/\?\s+|,?\s+and\s+(?=(?:how|what|where|when|who|which|is|are|do|does|did|can|could)\b)/i)
    : q.split(/[？?；;]+(?=\S)|，(?=還有|另外|以及|然後|再來|也想問)(?:還有|另外|以及|然後|再來|也想問)?/);
  const parts = raw.map((x) => x.trim().replace(/^(and|also)\s+/i, '')).filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return null;
  // a short follow-up (刊在哪？) or one that points back (他、that one) belongs to the part before it
  if (parts.some((x) => [...x].length < (en ? 12 : 4))) return null;
  if (parts.slice(1).some((x) => /他|她|它|這|那|\b(he|she|it|they|this|that|those|his|her|their)\b/i.test(x))) return null;
  return parts;
}

async function ask(req: Request, env: Env): Promise<Response> {
  PART ||= crypto.randomUUID();
  const inner = req.headers.get('X-Ask-Part') === PART;
  if (!inner && req.method === 'POST') {
    try {
      const b = (await req.clone().json()) as { q?: unknown; lang?: unknown; page?: unknown };
      const parts = splitAsk(String(b.q ?? '').trim().slice(0, 400));
      if (parts) {
        const ip = req.headers.get('CF-Connecting-IP') ?? 'anon';
        if (env.ASK_LIMIT && !(await env.ASK_LIMIT.limit({ key: ip })).success) return json({ error: 'slow down', mode: 'limited' }, 429);
        const outs = await Promise.all(parts.map((x) => ask(new Request(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ask-Part': PART }, body: JSON.stringify({ q: x, lang: b.lang, page: b.page }) }), env)
          .then((r) => r.json() as Promise<{ answer?: string; mode?: string; sources?: unknown[] }>)));
        // parts answered from the same page (email + office, both in the join page's FAQ) are left to the whole-question
        // path, whose FAQ matching already answers them once
        const firsts = outs.map((o) => (o.sources?.[0] as { url?: string } | undefined)?.url ?? '');
        if (outs.every((o) => o.mode === 'page' && o.answer) && new Set(firsts).size === firsts.length) {
          let off = 0;
          const answer = outs.map((o) => { const t = o.answer!.replace(/\[(\d+)\]/g, (_m, n) => `[${+n + off}]`); off += o.sources?.length ?? 0; return t; }).join('\n\n');
          return json({ answer, mode: 'page', sources: outs.flatMap((o) => o.sources ?? []) });
        }
        return askOne(req, env, true, false); // the limit was taken above
      }
    } catch { /* fall through to the whole question */ }
  }
  return askOne(req, env, inner, inner);
}

/** skipLimit: the rate limit was already taken; dataOnly: a part of a split question, answered from the data or not at all */
async function askOne(req: Request, env: Env, skipLimit = false, dataOnly = false): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const origin = new URL(req.url).origin;
  if (req.headers.get('Origin') && req.headers.get('Origin') !== origin) return json({ error: 'forbidden' }, 403);
  const ip = req.headers.get('CF-Connecting-IP') ?? 'anon';
  if (!skipLimit && env.ASK_LIMIT && !(await env.ASK_LIMIT.limit({ key: ip })).success) return json({ error: 'slow down', mode: 'limited' }, 429);
  let q = '', lang = 'zh-tw', at = '';
  try {
    const b = (await req.json()) as { q?: unknown; lang?: unknown; page?: unknown };
    q = String(b.q ?? '').trim().slice(0, 400);
    lang = b.lang === 'en' ? 'en' : 'zh-tw';
    // jury 20: "Who is the advisor…" asked on a Chinese page came back in Chinese. The answer follows the question's
    // language: English words and no Chinese is English, Chinese characters are Chinese, whatever page it was asked on
    // regress 22: "Is this one based on somebody's 碩論?" is English with one Chinese word: the language with more of the
    // question wins (English words against Chinese characters)
    const words = (String(b.q ?? '').match(/[a-z]{2,}/gi) ?? []).length, han = (String(b.q ?? '').match(/[\u3400-\u9fff]/g) ?? []).length;
    if (words >= 3 && words > han) lang = 'en';
    else if (han >= 2) lang = 'zh-tw';
    at = String(b.page ?? '').slice(0, 200).replace(/^\/(zh-tw|en)\//, `/${lang}/`); // the same page in the answer's language
  } catch { return json({ error: 'bad request' }, 400); }
  if (q.length < 2) return json({ error: 'empty question' }, 400);
  // 2026-12-03 owner: asked for Python or Fibonacci, the model wrote it. Requests outside the lab get a short reply in
  // the cat's voice (no model call, so no cost) and a way back to what it does know
  const off = offTopic(q, lang === 'en');
  if (off) return json({ answer: off, mode: 'page', sources: [] });
  // R78: 「江彌修老師跟實驗室合寫過幾篇？」 found nothing: the co-author list names him only in English
  for (const [zh, en] of [['江彌修', 'Mi-Hsiu Chiang'], ['許育進', 'Yu-Chin Hsu']]) if (q.includes(zh) && !q.includes(en)) q += `（${zh} = ${en}）`;

  cached ??= loadIndex(env, origin).catch((e) => { cached = null; throw e; });
  const ix = await cached;
  // "this paper" / "這篇" / "他的" asked on a paper or member page means that page
  const deictic = /這篇|本篇|這份|這位|這個人|(?<!其)他|(?<!其)她|\b(he|she|him|his|her|they|their|this (paper|study|article|person|member|one|work))\b/i.test(q);
  // R103: counts, member lists, awards and the home page's K-line come straight from the data. The model gave
  // "資產定價 8 篇" in one answer and "12 篇裡 6 篇" in another (both true, different wholes, neither said which), listed 4
  // of the 7 enrolled members, and answered "do any members have awards?" with "not found"
  const isEn = lang === 'en';
  const AREA: Record<string, Bi> = { empirical: { zh: '實證財務', en: 'Empirical Finance' }, behavioral: { zh: '行為財務', en: 'Behavioral Finance' }, pricing: { zh: '資產定價', en: 'Asset Pricing' }, ai: { zh: 'AI 與機器學習', en: 'AI and Machine Learning' }, forecast: { zh: '財務預測', en: 'Financial Forecasting' }, apps: { zh: '應用與視覺化', en: 'Applications and Visualization' } };
  const aName = (k: string) => AREA[k]?.[isEn ? 'en' : 'zh'] ?? k;
  type PA = { area: string; kind: string };
  const PS = pubs as PA[], TS = theses as { area: string }[];
  const onMemberPage = /^\/(zh-tw|en)\/members\/[a-z0-9-]+\/$/.test(at);
  // the home page's K-line: one candle per area, as tall as its papers and master's theses together
  if (!deictic && /K\s*線|K\s*棒|蠟燭|\bk-?line\b|\bcandle/i.test(q) && /代表|意思|是什麼|什麼|怎麼看|看懂|說明|\b(mean\w*|represent\w*|stand\w*|show\w*|what)\b/i.test(q)) {
    const rows = Object.keys(AREA).map((k) => [k, PS.filter((x) => x.area === k).length + TS.filter((x) => x.area === k).length] as const).sort((a, b) => b[1] - a[1]);
    const list = rows.map(([k, n]) => (isEn ? `${aName(k)} ${n}` : `${aName(k)} ${n} 篇`)).join(isEn ? ', ' : '、');
    const answer = isEn
      ? `The K-line on the home page is the lab's output, built from clay blocks: each candle is one research area, and the taller it is, the more papers and master's theses in that area. Right now: ${list}. Press play, top left, to watch the candles grow year by year; pick a candle to see that area's papers [1].`
      : `首頁的 K 線是用黏土積木排出的研究成果：每一根 K 棒是一個研究領域，越高代表那個領域的論文和碩士論文越多。現在是${list}。按左上角的播放鍵，K 棒會一年一年長高；點一根 K 棒，會帶你去看那個領域的論文 [1]。`;
    return json({ answer, mode: 'page', sources: [{ title: isEn ? 'Research by area' : '各領域的研究成果', url: `/${lang}/research/`, text: '' }] });
  }
  // R113: a paper named by its title and asked where it is (which area, which "tower" on the research page, where to
  // find it). The model answered "the site does not say" about a paper listed on the very page, and K-meow's
  // "show me where" went to the generic list heading. Answered from the data; the first source is the paper's own
  // place in the research list, so "show me where" lands on it
  {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').replace(/\s+/g, ' ').trim();
    const nq = norm(q);
    type PW = { id: string; kind: string; year: number; status?: string; title: string; venue?: string; area: string };
    const named = (pubs as PW[]).filter((p) => {
      const t = norm(p.title), head = norm(p.title.split(':')[0]);
      return nq.includes(t) || (head.length >= 14 && nq.includes(head)) || (t.length >= 24 && nq.includes(t.slice(0, 24)));
    });
    if (named.length === 1 && /哪|在哪|塔|位置|找|放在|領域|分類|where|which|find|locat|area|categor|tower/i.test(q)) {
      const p = named[0];
      const kindZh = p.kind === 'journal' ? '期刊論文' : '工作論文', kindEn = p.kind === 'journal' ? 'journal papers' : 'working papers';
      const venueZh = p.venue ? `，${p.status === 'forthcoming' ? '即將刊在' : '刊在'} ${p.venue}` : '';
      const venueEn = p.venue ? ` (${p.venue}, ${p.year}${p.status === 'forthcoming' ? ', forthcoming' : ''})` : ` (${p.year})`;
      const answer = isEn
        ? `"${p.title}"${venueEn} is in the ${aName(p.area)} area: on the research page it is one of the ${kindEn}, and one brick in the ${aName(p.area)} tower of the chart [1]. Its own page has the abstract and the citation [2].`
        : `〈${p.title}〉是${aName(p.area)}領域的${kindZh}（${p.year} 年${venueZh}）：在研究頁的「${kindZh}」清單裡，也是圖上「${aName(p.area)}」那座塔的一塊磚 [1]。它自己的頁面有摘要和引用格式 [2]。`;
      return json({ answer, mode: 'page', sources: [
        { title: isEn ? `Research · ${p.title}` : `研究成果 · ${p.title}`, url: `/${lang}/research/#${p.id}`, text: `${aName(p.area)} · ${p.year}` },
        { title: p.title, url: `/${lang}/papers/${p.id}/`, text: `${p.year}${p.venue ? ` · ${p.venue}` : ''}` },
      ] });
    }
  }
  // how many works one named area has: the count the home candle and the research page show, with what it is made of.
  // The model, or the cloud fallback that has no database rows, said "5 works" to "how many papers" (2 were theses) and
  // once counted grants in
  {
    const ALIAS: Record<string, RegExp> = {
      empirical: /實證財務|empirical/i, behavioral: /行為財務|behaviou?ral/i, pricing: /資產定價|asset[- ]pricing/i,
      ai: /\bAI\b|人工智慧|機器學習|machine learning/i, forecast: /財務預測|forecast/i, apps: /應用與視覺化|視覺化|visuali[sz]ation/i,
    };
    const named = Object.keys(ALIAS).filter((k) => ALIAS[k].test(q));
    if (!deictic && named.length === 1 && /幾篇|幾件|多少|how many|number of/i.test(q)) {
      const k = named[0];
      const j = PS.filter((x) => x.area === k && x.kind === 'journal').length, w = PS.filter((x) => x.area === k && x.kind === 'working').length;
      const t = TS.filter((x) => x.area === k).length, n = j + w + t;
      const partsZh = ([[j, '期刊論文'], [w, '工作論文'], [t, '碩士論文']] as const).filter(([c]) => c).map(([c, l]) => `${l} ${c} 篇`);
      const partsEn = ([[j, 'journal paper'], [w, 'working paper'], [t, "master's thesis"]] as const).filter(([c]) => c).map(([c, l]) => `${c} ${c === 1 ? l : l === "master's thesis" ? "master's theses" : l + 's'}`);
      const answer = isEn
        ? `${aName(k)} has ${n} works on the website: ${partsEn.join(', ') || 'none yet'}. That is the height of its candle on the home page [1].`
        : `${aName(k)}在網站上共有 ${n} 篇：${partsZh.join('、') || '目前還沒有'}。首頁那根 K 棒的高度就是這個數字 [1]。`;
      return json({ answer, mode: 'page', sources: [{ title: isEn ? `Research · ${aName(k)}` : `研究成果 · ${aName(k)}`, url: `/${lang}/research/#${k}`, text: '' }] });
    }
  }
  // which area has the most papers: say both wholes, so it agrees with the share answers
  if (!deictic && /(哪個|哪一個|哪類|什麼).{0,6}(領域|方向|主題)|\bwhich\b.{0,20}\b(area|field|topic)s?\b/i.test(q) && /最多|最常|most/i.test(q)) {
    const J = PS.filter((x) => x.kind === 'journal'), W = PS.filter((x) => x.kind === 'working');
    const by = (xs: PA[]) => Object.keys(AREA).map((k) => [k, xs.filter((x) => x.area === k).length] as const).sort((a, b) => b[1] - a[1]);
    const all = by(PS), top = all.filter(([, n]) => n === all[0][1]).map(([k]) => k);
    const jn = (k: string) => J.filter((x) => x.area === k).length;
    const answer = isEn
      ? `${top.map(aName).join(' and ')}: ${all[0][1]} of the lab's ${PS.length} papers (${J.length} journal papers and ${W.length} working papers), ${top.map((k) => `${jn(k)} of the ${J.length} journal papers`).join(', ')}. Next: ${all.filter(([k]) => !top.includes(k)).map(([k, n]) => `${aName(k)} ${n}`).join(', ')} [1].`
      : `論文最多的是${top.map(aName).join('和')}：實驗室全部 ${PS.length} 篇論文（期刊論文 ${J.length} 篇、工作論文 ${W.length} 篇）裡有 ${all[0][1]} 篇，其中期刊論文 ${top.map(jn).join('、')} 篇。其他領域是${all.filter(([k]) => !top.includes(k)).map(([k, n]) => `${aName(k)} ${n} 篇`).join('、')} [1]。`;
    return json({ answer, mode: 'page', sources: [{ title: isEn ? 'Research' : '研究成果', url: `/${lang}/research/`, text: '' }] });
  }
  type MF = { id: string; name: Bi; cohort: number; status: 'enrolled' | 'graduated'; awards?: Bi[] };
  const memberWords = /成員|學生|學長姐|同學|\bmembers?\b|\bstudents?\b|\balumni\b|\bgraduates\b/i.test(q)
    // R103: 「已經畢業的有誰？」 names no member word; the model then listed all twelve as graduated
    || /(已經?|有誰|哪些人|誰).{0,3}畢業(?!後)|畢業的.{0,3}(有誰|是誰|有哪些)|\bwho\b.{0,12}\bgraduated\b/i.test(q);
  // regress: 「哪些成員的研究跟台股有關？」 went to the model, which listed every member with "not mentioned". Members whose
  // interests, thesis, papers or projects name the topic come from the data; the rest are left out
  {
    const tz = q.match(/(?:跟|和|與|關於|有關)\s*「?([^「」？?，,。]{1,16}?)」?\s*(?:有關|相關)|(?:研究|做|在做)過?\s*「?([^「」？?，,。的]{1,16}?)」?\s*的(?:成員|人|學生|學長姐|同學)|(?:研究|做|在做)過?\s*「?([^「」？?，,。的]{1,16}?)」?\s*(?:相關|有關)的?(?:研究|題目|論文)|(?:成員|誰|哪些人|哪位|哪幾位)\s*(?:有在|在|有)?\s*(?:做|研究|碰)過?\s*「?([^「」？?，,。]{1,24}?)」?\s*(?:的?(?:研究|題目|主題))?\s*[？?]?$/);
    const te = q.match(/\b(?:which|who|any)\b.*\b(?:members?|students?|alumni|people)\b.*?\b(?:research\w*|work\w*|stud\w*)\b\s+(?:on|about|related to|in|with)\s+(?:the\s+)?([a-z][\w &'-]{1,40}?)\s*\??$/i);
    const raw = (tz?.[1] ?? tz?.[2] ?? tz?.[3] ?? tz?.[4] ?? te?.[1] ?? '').trim();
    if (raw && /成員|學生|學長姐|同學|誰|哪些人|哪位|\b(members?|students?|alumni|who)\b/i.test(q) && !/^(這|那|什麼|哪)/.test(raw) && !/誰|哪|什麼|甚麼|\b(who|which|what)\b/i.test(raw) && !/這篇|那篇|本篇/.test(q)) {
      const SYN: [RegExp, string[]][] = [
        [/^(台股|臺股|台灣股市|臺灣股市|台灣股票|taiwan(ese)? stocks?|taiwan stock market|twse)$/i, ['台股', '臺股', '台灣股', '臺灣股', '台灣上市', 'taiwan stock', 'taiwanese stock', 'in taiwan', 'taiwan equit', 'twse']],
        [/^(區塊鏈|blockchain|加密貨幣|crypto\w*)$/i, ['區塊鏈', 'blockchain', '加密', 'crypto', 'bitcoin', '比特幣']],
        [/^(基金|共同基金|mutual funds?|funds?)$/i, ['基金', 'fund']],
        [/^(esg|永續|sustainab\w*)$/i, ['esg', '永續', 'sustainab']],
        [/^(推薦|推薦系統|recommender( systems?)?|recommendation)$/i, ['推薦', 'recommend']],
        // jury 21: "Which members work on LLMs?" found no one (Generative AI & Agent Systems, an LLM working paper)
        [/^(llms?|large language models?|大型語言模型|語言模型|生成式\s*ai|生成式人工智慧|generative ai|gen\s?ai|ai\s*代理|ai agents?|agents?|gpt)$/i, ['llm', 'large language', '語言模型', '生成式', 'generative', 'genai', 'agent', '代理', 'gpt']],
      ];
      // 「大型語言模型或生成式 AI」 asks for either; "LLMs" is LLM
      const words = [...new Set(raw.split(/\s*(?:或|、|和|及|與|\/|,|\bor\b|\band\b)\s*/i).filter(Boolean)
        .flatMap((r) => SYN.find(([re]) => re.test(r) || re.test(r.replace(/s$/i, '')))?.[1] ?? [r.replace(/(?<=\w{3})s$/i, '')]))].map((w) => w.toLowerCase());
      type TM = { id: string; name: Bi; status: string; research?: string[]; projects?: { name: string; desc?: Bi }[]; bio?: Bi | null };
      type TF = { members: TM[]; papers: { title: string; tags?: string[]; plain?: Bi; authors: string[] }[]; theses: { member: string; title: Bi; plain?: Bi | null }[] };
      let f: TF | null = null;
      try { f = (await loadFacts(env, origin)) as unknown as TF; } catch { /* the model then */ }
      if (f) {
        const k = isEn ? 'en' : 'zh';
        const hit = (txt: string | undefined | null) => !!txt && words.some((w) => txt.toLowerCase().includes(w));
        const rows: { m: TM; why: string }[] = [];
        for (const m of f.members) {
          const th = f.theses.find((x) => x.member === m.id && (hit(x.title.zh) || hit(x.title.en) || hit(x.plain?.zh) || hit(x.plain?.en)));
          const pa = f.papers.find((x) => m.name.en && x.authors.includes(m.name.en) && (hit(x.title) || x.tags?.some(hit) || hit(x.plain?.zh) || hit(x.plain?.en)));
          const pr = m.projects?.find((x) => hit(x.name) || hit(x.desc?.zh) || hit(x.desc?.en));
          const ri = m.research?.find(hit);
          const bi = hit(m.bio?.zh) || hit(m.bio?.en);
          const why = th ? (isEn ? `master's thesis "${th.title.en}"` : `碩士論文〈${th.title.zh}〉`)
            : pa ? (isEn ? `paper "${pa.title}"` : `論文〈${pa.title}〉`)
            : pr ? (isEn ? `project ${pr.name}` : `專案「${pr.name}」`)
            : ri ? (isEn ? `research interest: ${ri}` : `研究興趣：${ri}`)
            : bi ? (isEn ? 'named in their profile' : '個人簡介提到') : '';
          if (why) rows.push({ m, why });
        }
        const sources = rows.map(({ m }) => ({ title: isEn ? `${m.name.en} · IFA Lab` : `${m.name.zh}｜IFA Lab`, url: `/${lang}/members/${m.id}/`, text: '' }));
        const answer = rows.length
          ? (isEn ? `${rows.length} member${rows.length > 1 ? 's' : ''} whose work relates to "${raw}":\n` : `研究跟「${raw}」有關的成員有 ${rows.length} 位：\n`) + rows.map(({ m, why }, i) => `- ${m.name[k]}${isEn ? ': ' : '：'}${why} [${i + 1}]`).join('\n')
          : (isEn ? `No member's interests, thesis, papers or projects on the site mention "${raw}" [1].` : `網站上沒有成員的研究興趣、碩論、論文或專案提到「${raw}」[1]。`);
        return json({ answer, mode: 'page', sources: rows.length ? sources : [{ title: isEn ? 'Members' : '成員', url: `/${lang}/members/`, text: '' }] });
      }
    }
  }
  // regress 22: 「他的碩論在做什麼？」 on a member page without a thesis got "couldn't find"; a named (or this page's)
  // member's thesis comes from the data, and a member without one is told so
  if (/碩論|碩士論文|\b(master'?s )?thesis\b/i.test(q) && !/延伸|改的|改寫|工作論文|\b(extend\w*|based on|working paper)\b/i.test(q)) {
    type MT = { id: string; name: Bi; status: string };
    type FT = { members: MT[]; theses: { member: string; academicYear: number; title: Bi; plain?: Bi | null }[] };
    let f: FT | null = null;
    try { f = (await loadFacts(env, origin)) as unknown as FT; } catch { /* the model then */ }
    const pid = onMemberPage ? at.split('/')[3] : '';
    const who = f?.members.find((m) => q.includes(m.name.zh) || (m.name.en && q.toLowerCase().includes(m.name.en.toLowerCase())))
      ?? (deictic && pid ? f?.members.find((m) => m.id === pid) : undefined);
    if (f && who) {
      const k = isEn ? 'en' : 'zh';
      const th = f.theses.find((x) => x.member === who.id);
      const src = [{ title: isEn ? `${who.name.en} · IFA Lab` : `${who.name.zh}｜IFA Lab`, url: `/${lang}/members/${who.id}/${th ? '#thesis' : ''}`, text: '' }];
      const answer = th
        ? (isEn ? `${who.name.en}'s master's thesis is "${th.title.en}" (AY ${th.academicYear + 1911}–${String(th.academicYear + 1912).slice(2)})${th.plain ? `: ${th.plain.en}` : '.'} [1]`
          : `${who.name.zh}的碩士論文是〈${th.title.zh}〉（${th.academicYear} 學年度）${th.plain ? `：${th.plain.zh}` : '。'}[1]`)
        : (isEn ? `The site does not list a master's thesis for ${who.name[k]}${who.status === 'enrolled' ? ', who is still studying at the lab' : ''} [1].`
          : `網站上沒有列出${who.name.zh}的碩士論文${who.status === 'enrolled' ? '，目前還在實驗室就讀' : ''}[1]。`);
      return json({ answer, mode: 'page', sources: src });
    }
  }
  // jury 18: 「黃鉅燊做過什麼研究？」 went to the model, which gave him another member's thesis. A named member's research
  // comes from the data: interests, thesis, papers they wrote and grants they ran
  if (/(做過|做了|在做|有做|研究了?)(什麼|哪些|甚麼)(研究|題目|主題)?|研究(什麼|哪些|方向|主題|題目|領域|興趣)|\b(research|worked on|work on|studied|studies)\b/i.test(q)
    && !/得獎|獎項|\bawards?\b|畢業後|去向|課程?|\bcourses?\b|幾篇|多少篇|碩論|碩士論文|\bthesis\b|\bhow many\b/i.test(q)) {
    type MR = { id: string; name: Bi; research?: string[] };
    type FR = { members: MR[]; papers: { title: string; year: number; kind: string; status?: string; venue: string | null; authors: string[] }[]; theses: { member: string; academicYear: number; title: Bi }[]; grants: { title: Bi; period: string; pi?: string; kind?: Bi }[] };
    let f: FR | null = null;
    try { f = (await loadFacts(env, origin)) as unknown as FR; } catch { /* the model then */ }
    const pageId = onMemberPage ? at.split('/')[3] : '';
    const who = f?.members.find((m) => q.includes(m.name.zh) || (m.name.en && q.toLowerCase().includes(m.name.en.toLowerCase())))
      ?? (deictic && pageId ? f?.members.find((m) => m.id === pageId) : undefined);
    if (f && who) {
      const k = isEn ? 'en' : 'zh';
      const nm = who.name[k];
      const lines: string[] = [];
      if (who.research?.length) lines.push(isEn ? `- Interests: ${who.research.join(', ')}` : `- 研究興趣：${who.research.join('、')}`);
      for (const x of f.theses.filter((x) => x.member === who.id)) lines.push(isEn ? `- Master's thesis: "${x.title.en}" (AY ${x.academicYear + 1911}–${String(x.academicYear + 1912).slice(2)})` : `- 碩士論文：〈${x.title.zh}〉（${x.academicYear} 學年度）`);
      for (const x of f.papers.filter((x) => who.name.en && x.authors.includes(who.name.en))) {
        const what = x.kind === 'working' ? (isEn ? 'working paper' : '工作論文') : (x.venue ?? (isEn ? 'journal paper' : '期刊論文'));
        lines.push(isEn ? `- Paper: "${x.title}" (${x.year || 'forthcoming'}, ${what})` : `- 論文：〈${x.title}〉（${x.year || '即將刊出'}，${what}）`);
      }
      for (const g of f.grants.filter((g) => who.name.en && g.pi === who.name.en)) lines.push(isEn ? `- Grant (PI): "${g.title.en}" (${g.period}${g.kind ? `, ${g.kind.en}` : ''})` : `- 主持計畫：〈${g.title.zh}〉（${g.period}${g.kind ? `，${g.kind.zh}` : ''}）`);
      const src = [{ title: isEn ? `${nm} · IFA Lab` : `${nm}｜IFA Lab`, url: `/${lang}/members/${who.id}/`, text: '' }];
      const answer = lines.length
        ? (isEn ? `${nm}'s research [1]:\n${lines.join('\n')}` : `${nm}的研究[1]：\n${lines.join('\n')}`)
        : (isEn ? `${nm}'s page does not list any research yet [1].` : `${nm}的個人頁還沒有列出研究[1]。`);
      return json({ answer, mode: 'page', sources: src });
    }
  }
  // where graduates went: every graduate, from the same field the join page lists (R104: the model left out the one
  // graduate without a destination; now she is listed as "not on the site")
  if (!deictic && !onMemberPage && /畢業後|出路|去向|去哪|去了哪|\bwhere\b.{0,30}\b(go|went|gone|work\w*|end\w* up)\b|\bafter (they )?graduat\w*/i.test(q) && /學長姐|畢業|校友|成員|\b(graduates?|alumni|members?|graduat\w*)\b/i.test(q)) {
    type GF = { id: string; name: Bi; cohort: number; status: string; now?: Bi | null };
    let all: GF[] = [];
    try { all = ((await loadFacts(env, origin)) as unknown as { members: GF[] }).members; } catch { /* the model then */ }
    const gs = all.filter((m) => m.status === 'graduated');
    const k = isEn ? 'en' : 'zh';
    // regress: 「江昱潔畢業後去哪裡工作？」 got every graduate; a named member gets only their own line
    const one = all.find((m) => q.includes(m.name.zh) || (m.name.en && q.toLowerCase().includes(m.name.en.toLowerCase())));
    if (one) {
      const src = [{ title: isEn ? 'Join us · Where graduates went' : '加入我們 · 學長姐畢業後去哪裡', url: `/${lang}/join/#where-h`, text: '' }];
      const answer = one.status !== 'graduated'
        ? (isEn ? `${one.name.en} has not graduated yet; still studying at the lab [1].` : `${one.name.zh}還沒畢業，目前仍在實驗室就讀[1]。`)
        : one.now
          ? (isEn ? `After graduating, ${one.name.en} went to ${one.now.en} [1].` : `${one.name.zh}畢業後到${one.now.zh}[1]。`)
          : (isEn ? `${one.name.en} has graduated, but the site does not list where ${one.name.en} went [1].` : `${one.name.zh}已經畢業，網站上沒有列出畢業後的去向[1]。`);
      return json({ answer, mode: 'page', sources: src });
    }
    if (gs.length) {
      const lines = gs.map((m) => `- ${m.name[k]}${isEn ? ': ' : '：'}${m.now ? m.now[k] : isEn ? 'not listed on the site' : '網站未列'}`).join('\n');
      const answer = isEn ? `Where the lab's ${gs.length} graduates went [1]:\n${lines}` : `實驗室 ${gs.length} 位畢業的學長姐去向 [1]：\n${lines}`;
      return json({ answer, mode: 'page', sources: [{ title: isEn ? 'Join us · Where graduates went' : '加入我們 · 學長姐畢業後去哪裡', url: `/${lang}/join/#where-h`, text: '' }] });
    }
  }
  // members: how many, who is enrolled, who has graduated
  if (!deictic && !onMemberPage && memberWords && /幾位|幾個|幾人|多少|有誰|哪些|是誰|名單|列出|\bhow many\b|\bwho\b|\bwhich\b|\blist\b/i.test(q)
    && !/獎|論文|碩論|去哪|工作|畢業後|出路|題目|研究|做什麼|收|招|\b(award|prize|thes|paper|work|job|career|research|topic|where|admit|accept|recruit)\w*/i.test(q)) {
    let ms: MF[] = [];
    try { ms = ((await loadFacts(env, origin)) as unknown as { members: MF[] }).members; } catch { /* the model then */ }
    if (ms.length) {
      const nm = (m: MF) => m.name[isEn ? 'en' : 'zh'];
      const enr = ms.filter((m) => m.status === 'enrolled'), grad = ms.filter((m) => m.status === 'graduated');
      const byCohort = (xs: MF[]) => [...new Set(xs.map((m) => m.cohort))].sort((a, b) => a - b).map((c) => isEn ? `cohort ${c}: ${xs.filter((m) => m.cohort === c).map(nm).join(', ')}` : `第 ${c} 屆 ${xs.filter((m) => m.cohort === c).map(nm).join('、')}`).join(isEn ? '; ' : '；');
      const onlyNow = /在學|目前|現在|現任|\b(current\w*|now|enrolled)\b/i.test(q), onlyGrad = /已經?畢業|畢業了|校友|\b(graduated|alumni|graduates)\b/i.test(q);
      const answer = onlyNow && !onlyGrad
        ? (isEn ? `${enr.length} members are enrolled now: ${byCohort(enr)} [1].` : `目前在學的成員有 ${enr.length} 位：${byCohort(enr)} [1]。`)
        : onlyGrad && !onlyNow
          ? (isEn ? `${grad.length} members have graduated: ${byCohort(grad)} [1].` : `已經畢業的成員有 ${grad.length} 位：${byCohort(grad)} [1]。`)
          : (isEn ? `The site lists ${ms.length} members: ${enr.length} enrolled (${byCohort(enr)}) and ${grad.length} graduated (${byCohort(grad)}) [1].` : `網站上有 ${ms.length} 位成員：在學 ${enr.length} 位（${byCohort(enr)}），已畢業 ${grad.length} 位（${byCohort(grad)}）[1]。`);
      return json({ answer, mode: 'page', sources: [{ title: isEn ? 'Lab members' : '實驗室成員', url: `/${lang}/members/`, text: '' }] });
    }
  }
  // awards: the lab's record on the history page (R104: member profiles also hold pre-lab awards and more items than
  // the record, so the count did not match the 14 the history page shows). The answer opens with the count, not 「有，」
  // regress 12/2: 「老師得過教學獎嗎？」 got the members' list; questions about the advisor go to the model (the advisor page has his award)
  const aboutAdvisor = /老師|教授|邱信瑜|指導|\b(prof(?:essor)?|advisor|Chiu|teaching)\b/i.test(q);
  if (!deictic && !onMemberPage && !aboutAdvisor && /得過|得獎|獲獎|獎項|拿過.{0,6}獎|什麼獎|\bawards?\b|\bprizes?\b|\bwon\b/i.test(q) && !/獎學金|scholarship/i.test(q)) {
    type EV = { date: string; kind: string; text: Bi; who: Bi[] };
    let evs: EV[] = [];
    try { evs = ((await loadFacts(env, origin)) as unknown as { events: EV[] }).events.filter((e) => e.kind === 'award'); } catch { /* the model then */ }
    if (evs.length) {
      const k = isEn ? 'en' : 'zh';
      evs.sort((x, y) => y.date.localeCompare(x.date));
      // one named member: only that member's awards
      const named = evs.flatMap((e) => e.who).find((w) => q.includes(w.zh) || q.toLowerCase().includes(w.en.toLowerCase()));
      if (named) evs = evs.filter((e) => e.who.some((w) => w.zh === named.zh));
      const lines = evs.map((e) => `- ${e.text[k].replace(/[。.]$/, '')}${e.who.length ? (isEn ? ` (${e.who.map((w) => w.en).join(', ')})` : `（${e.who.map((w) => w.zh).join('、')}）`) : ''}`).join('\n');
      const answer = named
        ? (isEn ? `${named.en} has ${evs.length} award${evs.length > 1 ? 's' : ''} on the history page [1]:\n${lines}` : `沿革頁記錄${named.zh}得過 ${evs.length} 座獎 [1]：\n${lines}`)
        : isEn ? `The history page records ${evs.length} awards won by lab members [1]:\n${lines}` : `沿革頁記錄了實驗室成員得過的 ${evs.length} 座獎 [1]：\n${lines}`;
      return json({ answer, mode: 'page', sources: [{ title: isEn ? 'History' : '沿革', url: `/${lang}/history/`, text: '' }] });
    }
  }
  // "which paper came out first / most recently?": straight from the publication list, sorted by year. Read from the
  // research page's passages, the model picked a 2016 paper as the earliest; the 2014 one sat in another passage (R77)
  const oldest = /最早|最舊|最久|第一篇|\b(earliest|oldest|first (?:journal )?(?:paper|article|publication))\b/i.test(q);
  const newest = /最新|最近(?:一篇|的一篇|發表|刊出)|\b(latest|newest|most recent)\b/i.test(q);
  if (!deictic && (oldest || newest) && !/碩士論文|碩論|成立|\b(thes[ie]s|founded|founding)\b/i.test(q) && /論文|發表|期刊|刊出|\b(paper|papers|publish\w*|journal|article|publication)\b/i.test(q)) {
    const js = (pubs as { id: string; kind: string; year: number; status?: string; title: string; venue?: string }[]).filter((p) => p.kind === 'journal').sort((a, b) => a.year - b.year);
    const out = js.filter((p) => p.status !== 'forthcoming');
    const soon = js.filter((p) => p.status === 'forthcoming');
    const pick = oldest ? out.filter((p) => p.year === out[0].year) : out.filter((p) => p.year === out[out.length - 1].year);
    const list = [...pick, ...(newest ? soon : [])];
    const sources = list.map((p) => ({ title: p.title, url: `/${lang}/papers/${p.id}/`, text: `${p.year} · ${p.venue ?? ''}` }));
    const t = (p: (typeof js)[number], i: number) => lang === 'en' ? `"${p.title}" (${p.venue}, ${p.year}) [${i + 1}]` : `${p.year} 年刊在 ${p.venue} 的〈${p.title}〉[${i + 1}]`;
    const answer = lang === 'en'
      ? `${oldest ? 'The earliest' : 'The most recent published'} journal paper is ${pick.map(t).join(' and ')}.${newest && soon.length ? ` Two more are forthcoming in ${soon[0].year}: ${soon.map((p, i) => t(p, pick.length + i)).join('; ')}.` : ''}`
      : `${oldest ? '最早' : '最新刊出'}的期刊論文是 ${pick.map(t).join('和')}。${newest && soon.length ? `另有 ${soon.length} 篇 ${soon[0].year} 年即將刊出：${soon.map((p, i) => t(p, pick.length + i)).join('、')}。` : ''}`;
    return json({ answer, mode: 'page', sources });
  }
  // "how many / which master's theses?": the thesis list itself. From the Chinese home page, which shows only the count,
  // the model listed five titles, two of them invented (R78)
  // "how many NSTC grants started in 2024 or later?": counted here from the grant list; the model kept dropping one (R82, R83)
  const gStart = q.match(/(20[12]\d)\s*年?\s*(以後|之後|以來|起|以前|之前|or later|onwards?|or after|or earlier|or before)|\b(since|after|before)\s+(20[12]\d)/i);
  if (!deictic && gStart && /國科會|計畫|\b(nstc|grants?|projects?)\b/i.test(q) && !/論文|paper|thes[ie]s/i.test(q)) {
    const y = +(gStart[1] ?? gStart[4]);
    const word = (gStart[2] ?? gStart[3] ?? '').toLowerCase();
    const before = /以前|之前|earlier|before/.test(word);
    const strict = word === 'after' || word === 'before';
    type G = { id: string; title: { zh: string; en: string }; period: string };
    const start = (g: G) => +g.period.slice(0, 4);
    const gs = (grants as G[]).filter((g) => (before ? (strict ? start(g) < y : start(g) <= y) : strict ? start(g) > y : start(g) >= y)).sort((a, b) => start(a) - start(b));
    const url = `/${lang}/research/`;
    const sources = gs.map((g) => ({ title: g.title[lang === 'en' ? 'en' : 'zh'], url, text: g.period }));
    const cond = lang === 'en' ? `${before ? 'started in' : 'started in'} ${y}${before ? (strict ? ' — before it' : ' or earlier') : strict ? ' — after it' : ' or later'}` : `${y} 年${before ? (strict ? '之前' : '以前（含）') : strict ? '之後' : '以後（含）'}開始`;
    const answer = !gs.length
      ? (lang === 'en' ? `None of the NSTC grants on the site ${cond.replace(' — ', ', ')}.` : `網站上沒有 ${cond}的國科會計畫。`)
      : lang === 'en'
        ? `${gs.length} NSTC ${gs.length === 1 ? 'grant' : 'grants'} ${strict ? `started ${word} ${y}` : `started in ${y} ${before ? 'or earlier' : 'or later'}`}: ${gs.map((g, i) => `"${g.title.en}" (${g.period}) [${i + 1}]`).join('; ')}.`
        : `${cond}的國科會計畫有 ${gs.length} 件：${gs.map((g, i) => `〈${g.title.zh}〉（${g.period}）[${i + 1}]`).join('；')}。`;
    return json({ answer, mode: 'page', sources });
  }
  const onMember = /^\/(zh-tw|en)\/members\/[a-z0-9-]+\/$/.test(at);
  const thesisQ = /碩士論文|碩論|\b(theses|thesis)\b/i.test(q) || (/畢業生|學長姐|\b(graduates?|alumni)\b/i.test(q) && /論文|\b(thesis|theses|papers?)\b/i.test(q));
  if (!deictic && thesisQ && /(沒有|無|缺).{0,8}(碩士論文|碩論)|(領域|area).{0,20}\b(no|without)\b|\b(no|without)\b.{0,20}thes[ie]s/i.test(q) && /領域|\bareas?\b/i.test(q)) {
    const names: Record<string, { zh: string; en: string }> = { empirical: { zh: '實證財務', en: 'Empirical Finance' }, behavioral: { zh: '行為財務', en: 'Behavioral Finance' }, pricing: { zh: '資產定價', en: 'Asset Pricing' }, ai: { zh: 'AI 與機器學習', en: 'AI and Machine Learning' }, forecast: { zh: '財務預測', en: 'Financial Forecasting' }, apps: { zh: '應用與視覺化', en: 'Applications and Visualization' } };
    const has = new Set((theses as { area: string }[]).map((x) => x.area));
    const none = Object.keys(names).filter((k) => !has.has(k)).map((k) => names[k][lang === 'en' ? 'en' : 'zh']);
    const some = Object.keys(names).filter((k) => has.has(k)).map((k) => `${names[k][lang === 'en' ? 'en' : 'zh']} ${(theses as { area: string }[]).filter((x) => x.area === k).length}`);
    const answer = lang === 'en'
      ? `${none.length} research areas have no master's thesis yet: ${none.join(', ')}. The theses so far are in ${some.map((x) => x.replace(/ (\d+)$/, ' ($1)')).join(', ')} [1].`
      : `還沒有碩士論文的領域有 ${none.length} 個：${none.join('、')}。目前的碩士論文分布在${some.map((x) => x.replace(/ (\d+)$/, ' $1 篇')).join('、')} [1]。`;
    return json({ answer, mode: 'page', sources: [{ title: lang === 'en' ? 'Research' : '研究成果', url: `/${lang}/research/`, text: '' }] });
  }
  // "how long from founding to the first thesis?" is a question about dates, left to the model with the history rows
  // shares and thesis→paper links come before the thesis list: their questions name theses too (R87)
  type P = { id: string; year: number; status?: string; title: string; venue?: string; kind: string; authors: string[] };
  const ap = pubs as P[];
  if (!deictic && /比例|百分比|佔|占|幾成|\b(share|percent(age)?|proportion|fraction)\b|%/i.test(q)) {
    const areaNames: Record<string, { zh: string; en: string; re: RegExp }> = {
      empirical: { zh: '實證財務', en: 'Empirical Finance', re: /實證|empirical/i },
      behavioral: { zh: '行為財務', en: 'Behavioral Finance', re: /行為|behaviou?ral/i },
      pricing: { zh: '資產定價', en: 'Asset Pricing', re: /定價|asset pricing|pricing/i },
      ai: { zh: 'AI 與機器學習', en: 'AI and Machine Learning', re: /\bAI\b|人工智慧|機器學習|[Mm]achine learning/ },
      forecast: { zh: '財務預測', en: 'Financial Forecasting', re: /預測|forecast/i },
      apps: { zh: '應用與視覺化', en: 'Applications and Visualization', re: /應用|視覺化|application|visuali[sz]ation/i },
    };
    const key = Object.keys(areaNames).find((k) => areaNames[k].re.test(q));
    const journal = /期刊|journal/i.test(q), working = /工作論文|working/i.test(q), thesis = /碩士論文|碩論|thes[ie]s/i.test(q);
    const works = /作品|成果|產出|\b(works?|outputs?)\b/i.test(q) || (thesis && /所有|全部|\ball\b/i.test(q));
    type W = { id: string; year: number; title: string; venue?: string; area: string; kind: string; url: string; who?: string };
    const papersW: W[] = (ap as (P & { area: string })[]).map((p) => ({ id: p.id, year: p.year, title: p.title, venue: p.venue, area: p.area, kind: p.kind, url: `/${lang}/papers/${p.id}/` }));
    const thesesW: W[] = (theses as { member: string; academicYear: number; area: string; title: { zh: string; en?: string } }[]).map((x) => ({ id: x.member, year: x.academicYear + 1911, title: (lang === 'en' ? x.title.en : x.title.zh) ?? x.title.zh, area: x.area, kind: 'thesis', url: `/${lang}/members/${x.member}/` }));
    const all = works ? [...papersW, ...thesesW] : papersW;
    const word = (k: string) => (lang === 'en'
      ? ({ journal: 'journal papers', working: 'working papers', thesis: "master's theses", papers: 'papers', works: 'works (papers and theses)' } as Record<string, string>)[k]
      : ({ journal: '期刊論文', working: '工作論文', thesis: '碩士論文', papers: '論文', works: '作品（論文加碩士論文）' } as Record<string, string>)[k]);
    let base: W[], hit: W[], part: string, whole: string;
    if (key) {
      // an area's share inside a kind (期刊 / 工作論文 / 碩論) or inside everything the words name
      const kind = journal ? 'journal' : working ? 'working' : thesis && !works ? 'thesis' : '';
      base = kind === 'thesis' ? thesesW : kind ? papersW.filter((w) => w.kind === kind) : all;
      hit = base.filter((w) => w.area === key);
      part = lang === 'en' ? areaNames[key].en : areaNames[key].zh;
      whole = word(kind || (works ? 'works' : 'papers'));
    } else if (journal || working || thesis) {
      // a kind's share of the whole
      const kind = journal ? 'journal' : working ? 'working' : 'thesis';
      base = kind === 'thesis' ? [...papersW, ...thesesW] : all;
      hit = base.filter((w) => w.kind === kind);
      part = word(kind);
      whole = word(kind === 'thesis' || works ? 'works' : 'papers');
    } else { base = []; hit = []; part = whole = ''; }
    if (base.length) {
      hit.sort((x, y) => y.year - x.year);
      const pct = Math.round((hit.length / base.length) * 1000) / 10;
      const sources = hit.map((w) => ({ title: w.title, url: w.url, text: `${w.year}${w.venue ? ` · ${w.venue}` : ''}` }));
      const answer = lang === 'en'
        ? `${part}: ${hit.length} of the lab's ${base.length} ${whole}, ${pct}%${hit.length ? `: ${hit.map((w, i) => `"${w.title}" (${w.year}) [${i + 1}]`).join('; ')}` : ''}.`
        : `實驗室 ${base.length} 篇${whole}裡，${part}有 ${hit.length} 篇，佔 ${pct}%${hit.length ? `：${hit.map((w, i) => `〈${w.title}〉（${w.year}）[${i + 1}]`).join('；')}` : ''}。`;
      return json({ answer, mode: 'page', sources });
    }
  }
  // which paper grew out of which master's thesis (R87: the model told it backwards). Same rule as the paper page:
  // a member author wrote the thesis and the titles open the same way.
  // R88: asked on a paper's own page with "this paper" / 這篇, the same answer for that one paper (the deictic check had
  // sent it to the model, which told it backwards with the wrong academic year)
  const paperAt = at.match(/^\/(?:zh-tw|en)\/papers\/([a-z0-9-]+)\/$/)?.[1];
  const growsQ = /碩士論文|碩論|thes[ie]s/i.test(q) && /延伸|發展|改寫|改(?!善)|出自|來源|來自|源自|有關|關係|變成|誰的|\b(whose|origin)\b|\b(grew|based|came|turned|became|relat\w*|from|link\w*)\b/i.test(q);
  // R89: on a paper's page any thesis-and-origin question is about that paper ("Is this one based on somebody's 碩論?")
  const thisPaper = !!paperAt && growsQ;
  if (thisPaper || (!deictic && growsQ && /論文|發表|\b(papers?|published)\b/i.test(q.replace(/碩士論文|碩論/g, '')))) {
    const opening = (x: string) => (x.split(':')[0].length < x.length ? x.split(':')[0] : x.split(/\s+/).slice(0, 4).join(' ')).trim().toLowerCase();
    const pageName = (l: string, id: string) => ix.ps.find((x) => x.lang === l && x.url === `/${l}/members/${id}/`)?.title.split(/\s*[｜|]\s*/)[0];
    const ths0 = theses as { member: string }[];
    const enNames = new Map<string, string>(ths0.flatMap((x) => { const n = pageName('en', x.member); return n ? [[n, x.member] as [string, string]] : []; }));
    const ths = theses as { member: string; academicYear: number; title: { zh: string; en?: string } }[];
    const pairs = (ap as P[]).flatMap((p) => {
      const ids = new Set(p.authors.map((a) => enNames.get(a)).filter(Boolean));
      const t = ths.find((x) => ids.has(x.member) && opening(x.title.en ?? '') === opening(p.title));
      return t ? [{ p, t }] : [];
    });
    const ql2 = q.toLowerCase();
    const named = pairs.filter(({ p, t }) => ql2.includes(opening(p.title)) || q.includes(t.title.zh.split('：')[0]) || ql2.includes(p.id));
    const list = thisPaper ? pairs.filter(({ p }) => p.id === paperAt) : named.length ? named : pairs;
    if (thisPaper && !list.length) {
      const answer = lang === 'en' ? 'This paper did not grow out of a master’s thesis: the site does not link it to any thesis from the lab.' : '這篇沒有對應的碩士論文：網站上沒有標出它延伸自實驗室的哪篇碩論。';
      return json({ answer, mode: 'page', sources: [] });
    }
    if (list.length) {
      const nameOf = (id: string) => pageName(lang, id) ?? id;
      const sources = list.flatMap(({ p, t }) => [{ title: p.title, url: `/${lang}/papers/${p.id}/`, text: `${p.year}` }, { title: lang === 'en' ? t.title.en ?? t.title.zh : t.title.zh, url: `/${lang}/members/${t.member}/`, text: `${t.academicYear}` }]);
      const answer = lang === 'en'
        ? list.map(({ p, t }, i) => `The ${p.kind === 'working' ? 'working paper' : 'paper'} "${p.title}" grew out of ${nameOf(t.member)}'s master's thesis ${(t.title.en ?? '').toLowerCase() === p.title.toLowerCase() ? 'of the same title' : `"${t.title.en}"`} (academic year ${t.academicYear}) [${2 * i + 1}][${2 * i + 2}].`).join(' ')
        : list.map(({ p, t }, i) => `${p.kind === 'working' ? '工作論文' : '論文'}〈${p.title}〉延伸自${nameOf(t.member)}的碩士論文〈${t.title.zh}〉（${t.academicYear} 學年度）[${2 * i + 1}][${2 * i + 2}]。`).join('');
      return json({ answer, mode: 'page', sources });
    }
  }
  // regress 20: "What did the lab publish in 2025?" went to the model, which found nothing. A year's output comes from
  // the data: papers dated that year (journal and working) and theses finished that summer
  {
    const yo = q.match(/\b(20[12]\d)\b/)?.[1];
    if (yo && !deictic && /發表|成果|產出|出了什麼|\b(publish\w*|output|produce\w*|put out)\b/i.test(q)
      && !/碩士論文|碩論|工作論文|期刊|計畫|獎|畢業|最早|最新|\b(thes[ie]s|working papers?|journals?|grants?|awards?|graduat\w*|earliest|latest|newest)\b/i.test(q)) {
      type YP = { id: string; kind: string; year: number; status?: string; title: string; venue?: string };
      type YT = { member: string; academicYear: number; title: { zh: string; en: string } };
      const ps = (pubs as YP[]).filter((x) => x.year === +yo);
      const ts = (theses as YT[]).filter((x) => x.academicYear + 1912 === +yo);
      const nm = (id: string) => ix.ps.find((x) => x.lang === lang && x.url === `/${lang}/members/${id}/`)?.title.split(/\s*[｜|]\s*/)[0] ?? id;
      const sources = [
        ...ps.map((x) => ({ title: x.title, url: `/${lang}/papers/${x.id}/`, text: '' })),
        ...ts.map((x) => ({ title: x.title[isEn ? 'en' : 'zh'], url: `/${lang}/members/${x.member}/`, text: '' })),
      ];
      const pl = ps.map((x, i) => isEn
        ? `- ${x.kind === 'working' ? 'Working paper' : 'Journal paper'}: "${x.title}"${x.venue ? `, ${x.venue}` : ''}${x.status === 'forthcoming' ? ' (forthcoming)' : ''} [${i + 1}]`
        : `- ${x.kind === 'working' ? '工作論文' : '期刊論文'}：〈${x.title}〉${x.venue ? `，${x.venue}` : ''}${x.status === 'forthcoming' ? '（即將刊出）' : ''} [${i + 1}]`);
      const tl = ts.map((x, i) => isEn
        ? `- Master's thesis: ${nm(x.member)}, "${x.title.en}" [${ps.length + i + 1}]`
        : `- 碩士論文：${nm(x.member)}〈${x.title.zh}〉[${ps.length + i + 1}]`);
      if (ps.length || ts.length) {
        const what = isEn
          ? [ps.length && `${ps.length} paper${ps.length === 1 ? '' : 's'}`, ts.length && `${ts.length} master's thes${ts.length === 1 ? 'is' : 'es'}`].filter(Boolean).join(' and ')
          : [ps.length && `${ps.length} 篇論文`, ts.length && `${ts.length} 本碩士論文`].filter(Boolean).join('、');
        const answer = (isEn ? `In ${yo} the site lists ${what}:\n` : `網站上 ${yo} 年有 ${what}：\n`) + [...pl, ...tl].join('\n');
        return json({ answer, mode: 'page', sources });
      }
    }
  }
  if (!deictic && !onMember && thesisQ && !/多久|多長|隔了|\bhow long\b/i.test(q) && /幾|多少|哪些|哪幾|哪位|哪一位|誰|列出|有什麼|有哪|完成|\b(how many|which|who|list|what are|wrote|by whom|finished|completed)\b/i.test(q)) {
    type T = { member: string; academicYear: number; area: string; title: { zh: string; en: string }; plain?: { zh: string; en: string } };
    let ts = (theses as T[]).slice().sort((a, b) => a.academicYear - b.academicYear);
    // R79: "finished in 2026?" listed all five. A thesis of academic year N is finished in the summer of N + 1912;
    // "113 學年度" is taken as it is
    const yr = q.match(/\b(20[12]\d)\b/)?.[1], ay = q.match(/(1[01]\d)\s*學年/)?.[1];
    if (ay) ts = ts.filter((x) => x.academicYear === +ay);
    else if (yr) ts = ts.filter((x) => x.academicYear + 1912 === +yr || (/以來|之後|since|after/i.test(q) && x.academicYear + 1912 >= +yr));
    // "whose thesis is about funds?": the topic after 跟/和/與 … 有關, or after about / related to / on
    const topic = q.match(/[跟和與](.{1,10}?)(?:有關|相關)/)?.[1] ?? q.match(/關於(.{1,10}?)的/)?.[1] ?? q.match(/\b(?:about|related to|on|involve|involving|use|using)\s+([a-z][a-z -]{2,30})/i)?.[1];
    if (topic) {
      const syn: [RegExp, string][] = [[/基金|fund/i, '基金 fund'], [/股票|股市|stock/i, '股 stock'], [/推薦|recommend/i, '推薦 recommend'], [/圖|graph/i, '圖 graph'], [/機器學習|machine learning|\bml\b/i, '機器學習 machine learning']];
      const keys = syn.filter(([re]) => re.test(topic)).flatMap(([, k]) => k.split(' '));
      const words = keys.length ? keys : [topic.trim().toLowerCase()];
      ts = ts.filter((x) => { const h = `${x.title.zh} ${x.title.en} ${x.plain?.zh ?? ''} ${x.plain?.en ?? ''}`.toLowerCase(); return words.some((w) => h.includes(w)); });
    }
    // "theses in the AI area" / 「應用與視覺化領域的碩士論文」: the six areas by the names the site uses (R83 listed all five)
    const areaRe: [string, RegExp][] = [
      ['ai', /AI 與機器學習|AI\s*(?:and|&)\s*Machine Learning|機器學習領域|\bAI area\b/i], ['apps', /應用與視覺化|視覺化|Applications? and Visuali[sz]ation|\bvisuali[sz]ation\b/i],
      ['forecast', /財務預測|Financial Forecasting|\bforecasting\b/i], ['pricing', /資產定價|Asset Pricing/i], ['behavioral', /行為財務|Behaviou?ral Finance/i], ['empirical', /實證財務|Empirical Finance/i],
    ];
    const ak = areaRe.find(([, re]) => re.test(q))?.[0];
    if (ak) ts = ts.filter((x) => x.area === ak);
    if (!ts.length) return json({ answer: lang === 'en' ? 'None of the master’s theses on the site fits that.' : '網站上的碩士論文沒有符合這個條件的。', mode: 'page', sources: [] });

    const who = (id: string) => ix.ps.find((p) => p.lang === lang && p.url === `/${lang}/members/${id}/`)?.title.split(/\s*[｜|]\s*/)[0] ?? id;
    const sources = ts.map((x) => ({ title: x.title[lang === 'en' ? 'en' : 'zh'], url: `/${lang}/members/${x.member}/`, text: `${who(x.member)} · ${x.academicYear}` }));
    const answer = lang === 'en'
      ? `${ts.length < (theses as unknown[]).length ? `${ts.length} master’s ${ts.length === 1 ? 'thesis fits' : 'theses fit'}` : `The site lists ${ts.length} master's theses`}: ${ts.map((x, i) => `${who(x.member)}, "${x.title.en}" (academic year ${x.academicYear}) [${i + 1}]`).join('; ')}.`
      : `${ts.length < (theses as unknown[]).length ? `符合的碩士論文有 ${ts.length} 篇` : `網站列出 ${ts.length} 篇碩士論文`}：${ts.map((x, i) => `${who(x.member)}〈${x.title.zh}〉（${x.academicYear} 學年度）[${i + 1}]`).join('；')}。`;
    return json({ answer, mode: 'page', sources });
  }
  // "papers with Mi-Hsiu Chiang?" / "co-authors with more than one paper?": counted from the author lists, the same
  // count the collaboration page shows as ×5 (R79: "Yu-Chin Hsu" came back "not on the site", Chao-Jung Chen was added)
  const coNames = !deictic ? [...new Set(ap.flatMap((p) => p.authors))].filter((a) => a !== 'Hsin-Yu Chiu' && q.toLowerCase().includes(a.toLowerCase())) : [];
  const coName = coNames.join(lang === 'en' ? ' and ' : ' 和 ');
  if (coNames.length && /合寫|合著|一起寫|共同|同時|幾篇|哪些|哪篇|哪幾|\b(co-?author\w*|with|wrote|written|papers?|how many|which|both|together)\b/i.test(q)) {
    const ps2 = ap.filter((p) => coNames.every((n) => p.authors.includes(n))).sort((a, b) => b.year - a.year);
    if (!ps2.length) return json({ answer: lang === 'en' ? `No paper on the site lists both ${coName}.` : `網站上沒有 ${coName} 同時列名的論文。`, mode: 'page', sources: [] });
    const sources = ps2.map((p) => ({ title: p.title, url: `/${lang}/papers/${p.id}/`, text: `${p.year}${p.venue ? ` · ${p.venue}` : ''}` }));
    const answer = lang === 'en'
      ? `${coName} co-wrote ${ps2.length} paper${ps2.length === 1 ? '' : 's'} with Prof. Chiu: ${ps2.map((p, i) => `"${p.title}" (${p.year}${p.venue ? `, ${p.venue}` : ', working paper'}) [${i + 1}]`).join('; ')}.`
      : `${coName} 和邱老師合寫過 ${ps2.length} 篇：${ps2.map((p, i) => `〈${p.title}〉（${p.year}${p.venue ? `，${p.venue}` : '，工作論文'}）[${i + 1}]`).join('；')}。`;
    return json({ answer, mode: 'page', sources });
  }
  if (!deictic && /(合寫|合作|合著|共同作者).{0,12}(超過|不只|兩篇以上|多篇|最多)|(超過|不只|兩篇以上|多篇|最多).{0,12}(合寫|合作|合著|共同作者)|\b(more than one|multiple|several|most) (?:papers?|times)\b|\bco-?authors?\b.{0,40}\b(more than one|multiple|most)\b/i.test(q)) {
    const n = new Map<string, number>(); for (const p of ap) for (const a of p.authors) if (a !== 'Hsin-Yu Chiu') n.set(a, (n.get(a) ?? 0) + 1);
    const many = [...n].filter(([, k]) => k > 1).sort((a, b) => b[1] - a[1]);
    const answer = lang === 'en'
      ? `${many.length} co-authors have written more than one paper with Prof. Chiu: ${many.map(([a, k]) => `${a} (${k})`).join(', ')} [1]. Everyone else on the list has one.`
      : `和邱老師合寫超過一篇的有 ${many.length} 位：${many.map(([a, k]) => `${a}（${k} 篇）`).join('、')}[1]。其他合作者各一篇。`;
    return json({ answer, mode: 'page', sources: [{ title: lang === 'en' ? 'Collaboration' : '合作', url: `/${lang}/collaboration/`, text: many.map(([a, k]) => `${a} ×${k}`).join(', ') }] });
  }
  // "which papers are in <journal>?": the publication list, matched on the journal's name
  const ql = q.toLowerCase();
  const listQ = /幾篇|多少篇|哪幾|哪些|哪一篇|哪篇|列出|有什麼|有哪|\b(which|how many|list|what papers|papers? (?:in|published in))\b/i.test(q) && !/影響|排名|分區|審稿|點數|\b(impact|IF|rank\w*|quartile|Q[1-4]|review time|acceptance|h-index|citations?)\b/i.test(q);
  const venue = !deictic && listQ ? [...new Set((pubs as { venue?: string }[]).map((p) => p.venue).filter((v): v is string => !!v))].sort((a, b) => b.length - a.length).find((v) => ql.includes(v.toLowerCase())) : undefined;
  if (venue) {
    const vs = (pubs as { id: string; year: number; status?: string; title: string; venue?: string }[]).filter((p) => p.venue === venue).sort((a, b) => b.year - a.year);
    const sources = vs.map((p) => ({ title: p.title, url: `/${lang}/papers/${p.id}/`, text: `${p.year} · ${venue}` }));
    const soon = (p: (typeof vs)[number]) => p.status === 'forthcoming' ? (lang === 'en' ? ', forthcoming' : '，即將刊出') : '';
    const answer = lang === 'en'
      ? `${vs.length} of the lab's papers ${vs.length === 1 ? 'is' : 'are'} in ${venue}: ${vs.map((p, i) => `"${p.title}" (${p.year}${soon(p)}) [${i + 1}]`).join('; ')}.`
      : `刊在 ${venue} 的有 ${vs.length} 篇：${vs.map((p, i) => `〈${p.title}〉（${p.year}${soon(p)}）[${i + 1}]`).join('；')}。`;
    return json({ answer, mode: 'page', sources });
  }
  // regress 21: with the Spark away, the cloud model said "couldn't find" for working papers by year and for journals
  // published in more than once. Both come from the publication list
  {
    type WP = { id: string; kind: string; year: number; status?: string; title: string; venue?: string };
    const all = pubs as WP[];
    const wy = q.match(/\b(20[12]\d)\b/)?.[1];
    if (!deictic && wy && /工作論文|\bworking papers?\b/i.test(q) && !/碩士論文|碩論|\bthes[ie]s\b|延伸|\bextend\w*/i.test(q)) {
      const after = /以後|之後|以來|起|\b(or later|since|after|onwards?|and later)\b/i.test(q);
      const ws = all.filter((x) => x.kind === 'working' && (after ? x.year >= +wy : x.year === +wy)).sort((a, b) => b.year - a.year);
      const when = (lang === 'en') ? `${after ? `from ${wy} on` : `in ${wy}`}` : `${wy} 年${after ? '以後' : ''}`;
      const answer = ws.length
        ? ((lang === 'en') ? `${ws.length} working paper${ws.length === 1 ? '' : 's'} ${when}: ` : `${when}的工作論文有 ${ws.length} 篇：`) + ws.map((x, i) => (lang === 'en') ? `"${x.title}" (${x.year}) [${i + 1}]` : `〈${x.title}〉（${x.year}）[${i + 1}]`).join((lang === 'en') ? '; ' : '；') + ((lang === 'en') ? '.' : '。')
        : ((lang === 'en') ? `The site lists no working papers ${when}.` : `網站上沒有${when}的工作論文。`);
      return json({ answer, mode: 'page', sources: ws.length ? ws.map((x) => ({ title: x.title, url: `/${lang}/papers/${x.id}/`, text: `${x.year}` })) : [{ title: (lang === 'en') ? 'Research' : '研究', url: `/${lang}/research/`, text: '' }] });
    }
    if (!deictic && /期刊|\bjournals?\b/i.test(q) && /不只一次|超過一次|多次|重複|兩篇以上|一篇以上|\b(more than once|multiple times|repeatedly|twice|two or more|more than one paper)\b/i.test(q)) {
      const by = new Map<string, WP[]>();
      for (const x of all) if (x.kind === 'journal' && x.venue) by.set(x.venue, [...(by.get(x.venue) ?? []), x]);
      const rep = [...by].filter(([, v]) => v.length > 1).sort((a, b) => b[1].length - a[1].length);
      const flat = rep.flatMap(([, v]) => v);
      let n = 0;
      const answer = rep.length
        ? ((lang === 'en') ? `${rep.length} journal${rep.length === 1 ? '' : 's'} carry more than one of the lab's papers:\n` : `刊過不只一篇的期刊有 ${rep.length} 本：\n`)
          + rep.map(([v, ps]) => `- ${v}${(lang === 'en') ? ` (${ps.length}): ` : `（${ps.length} 篇）：`}${ps.map((x) => (lang === 'en') ? `"${x.title}" (${x.year || 'forthcoming'}) [${++n}]` : `〈${x.title}〉（${x.year || '即將刊出'}）[${++n}]`).join((lang === 'en') ? '; ' : '；')}`).join('\n')
        : ((lang === 'en') ? 'No journal on the site carries more than one of the lab’s papers.' : '網站上沒有刊過兩篇以上的期刊。');
      return json({ answer, mode: 'page', sources: flat.map((x) => ({ title: x.title, url: `/${lang}/papers/${x.id}/`, text: `${x.year} · ${x.venue}` })) });
    }
  }
  // R88: questions the join page answers (FAQ and the two-year plan). Left to the model, "do I need to publish to
  // graduate?" came back with an invented journal-or-conference rule, and Room 712, the Mid-Autumn barbecue and
  // conference travel came back "couldn't find". Every part of the question (split at ？) has to be one of these
  // topics; a question that also asks anything else still goes to the model.
  const en = lang === 'en';
  const J = (h: string) => `/${lang}/join/${h}`;
  // jury 21: "How do I apply, and do I need a finance background?" answered only the second half: ", and <question>" is
  // a second part too
  const parts = q.split(/[？?；;。]+|,?\s+and\s+(?=(?:how|what|where|when|do|does|is|are|can|could|should)\b)|，(?=還有|另外|以及|然後)/i).map((s) => s.trim()).filter((s) => s.length >= 2);
  const needQ = /要|需要|一定|必須|規定|條件|門檻|\b(need|have to|must|required?|requirement|necessary|mandatory|do i|is it|should i)\b/i;
  const faqTopics: { id?: string; re: RegExp; not?: RegExp; also?: RegExp; zh: (s: string) => string; en: (s: string) => string; src: string[] }[] = [
    { // publishing as a condition for graduating
      re: /(發表|投稿|期刊|\b(publish\w*|publications?|journals?)\b).*(畢業|\bgraduat\w*)|(畢業|\bgraduat\w*).*(發表|投稿|期刊|\b(publish\w*|publications?|journals?)\b)/i,
      also: needQ, not: /成員|學長|學姐|哪些|哪位|誰|\b(which|who|members?|alumni|graduates)\b/i,
      zh: () => '網站上沒有把發表論文列為畢業條件：實驗室「畢業也沒有硬性規定的標準，進度跟老師討論著走」[1]。系上的規定是修滿畢業學分（管理組 33、資訊系統組 30）、碩士班進修英文 70 分以上，再通過碩士論文口試[2]；成果有機會的話，可以整理成工作論文[2]。想確認細節可以寄信問邱信瑜老師（hychiu@ncu.edu.tw）。',
      en: () => 'The website does not list publishing a paper as a graduation requirement: the lab has "no fixed bar for graduating: you set the pace with Prof. Chiu" [1]. The department asks for the credits (33 on the management track, 30 on the information systems track), a year of graduate English at 70 or above, and the thesis defense [2]; if the results work out, they can become a working paper [2]. To be sure, email Prof. Hsin-Yu Chiu (hychiu@ncu.edu.tw).',
      src: ['#faq-h', '#road-h'] },
    { // coming from another field
      re: /(不是讀|不是唸|沒學過|沒修過|沒讀過|沒有.{0,6}背景|非本科|非資管|跨領域|轉領域|外系|\b(background|not from|never (?:studied|took)|didn't study|non-(?:it|im|cs|finance))\b)/i,
      also: /申請|加入|進|可以|能不能|收|需要|要先|一定要|\b(apply|join|get in|accept\w*|admit\w*|can i|need|have to|must)\b/i, not: /老師|教授|\bprof\w*|\bchiu\b|銀行|\bbank\w*/i,
      zh: (s) => `${needQ.test(s) && !/可以|能不能/.test(s) ? '不用。' : '可以。'}實驗室適合「想拿真實資料做研究的學生」，不懂金融也沒關係[1]。不是資管背景的話，系上規定的先修課（資料庫管理、系統分析與設計；管理組另要經濟、會計、統計三選二，資訊系統組要程式設計 6 學分和資料結構 3 學分）沒修過的要先排進課表，先修課不列入畢業學分[2]。`,
      en: (s) => `${needQ.test(s) && !/\bcan i\b/i.test(s) ? 'No.' : 'Yes.'} The lab is for "students who want to do research on real data", and no finance background is needed [1]. Coming from outside information management, plan in the department’s prerequisites you have not taken (database management and systems analysis & design; two of economics, accounting and statistics on the management track, or 6 credits of programming and 3 of data structures on the information systems track); they do not count toward the degree [2].`,
      src: ['#faq-h', '#road-h'] },
    { // where the lab is
      id: 'where',
      re: /(實驗室|研究室|辦公室|你們|lab).{0,10}(在哪|哪裡|位置|地點|地址|哪一?棟|哪間|怎麼去|幾樓)|\bwhere\b.{0,30}\b(lab|located|you|office|room)\b|\b(located|location|address|which (?:room|building)|find the lab)\b/i,
      not: /畢業|工作|去向|實習|發表|刊|論文|住|家|資料|教|任職|之前|以前|來自|出身|\b(graduat\w*|went|go|work(?:s|ing|ed)?|intern\w*|publish\w*|journals?|papers?|home|live|data|before|teach\w*|taught|from)\b/i,
      zh: () => '實驗室在中央大學志希館 712 室，可以直接來找學長姐聊[1]；邱信瑜老師的辦公室在管理二館 I1‑932[1]。學校地址是 32001 桃園市中壢區中大路 300 號。',
      en: () => 'The lab is in Room 712, Zhixi Building, National Central University; drop by to chat with current students [1]. Prof. Chiu’s office is Room I1‑932, Management Building II [1]. The university’s address is No. 300, Zhongda Rd., Zhongli District, Taoyuan City 32001, Taiwan.',
      src: ['#faq-h'] },
    { // jury 17: 「怎麼申請？」 came back "the site does not say"; the join page has the three steps
      re: /怎麼申請|如何申請|申請(方式|流程|管道|步驟)|怎麼(加入|進來|進實驗室|找老師)|如何(加入|進入實驗室)|要怎麼(做|開始)|\bhow (?:do|can|should) i (?:apply|join|get in(?:to)?)\b|\bhow to (?:apply|join)\b|\bapplication process\b/i,
      not: /碩士班考試|甄試.*(日期|時間)|學費|獎學金|\b(tuition|scholarship|exam date)\b/i,
      zh: () => '加入 IFA Lab 分三步：1. 寄一封信給邱信瑜老師（hychiu@ncu.edu.tw），三五句話介紹自己、修過的課和好奇的題目；想考碩士班的話，在甄試或考試報名前就來信。2. 到志希館 712 跟學長姐聊實驗室的日常，再跟老師約時間。3. 從六個研究領域挑一個，或帶自己想做的題目來，先用一個小資料集做做看 [1]。',
      en: () => 'Joining IFA Lab takes three steps: 1. Email Prof. Hsin-Yu Chiu (hychiu@ncu.edu.tw) with a few lines about you, the courses you took and what you are curious about; applying for the master’s program, write before the application window. 2. Drop by Room 712, Zhixi Building, to chat with current students, then book a time with the advisor. 3. Pick one of the six research areas or bring your own idea, and start with a small dataset [1].',
      src: ['#steps-h'] },
    { // jury 17: 「老師的 email 是什麼？」 went to the model, which missed the contact details in every page's footer
      id: 'contact',
      re: /e-?mail|信箱|電子郵件|郵件地址|電話|分機|聯絡方式|怎麼聯絡|如何聯絡|聯繫方式|\b(contact|reach (?:him|prof|the lab)|phone|call)\b/i,
      not: /範本|怎麼寫|寫什麼|內容|\b(template|what to write)\b/i,
      zh: () => '寄信給邱信瑜老師：hychiu@ncu.edu.tw；電話 03-4227151 分機 66533[1]。老師的辦公室在管理二館 I1‑932，實驗室在志希館 712 室[1]。',
      en: () => 'Email Prof. Hsin-Yu Chiu at hychiu@ncu.edu.tw, or call +886-3-4227151 ext. 66533 [1]. His office is Room I1‑932, Management Building II; the lab is Room 712, Zhixi Building [1].',
      src: ['#faq-h'] },
    { // life outside research
      re: /聚餐|聚會|出遊|烤肉|中秋|感情|團康|下班|私底下|一起玩|\b(hang out|socialis\w*|socializ\w*|social life|outside (?:of )?(?:research|work|the lab)|outings?|parties|party|get-?togethers?|barbecue|bbq|team building)\b/i,
      zh: () => '有，每年中秋節會去邱老師家烤肉[1]。平常是每週 meeting 一次，報告進度、一起討論，壓力不大[1]。其他聚會網站上沒有寫，可以來志希館 712 問問學長姐[2]。',
      en: () => 'Yes: every Mid-Autumn Festival the lab has a barbecue at Prof. Chiu’s place [1]. Day to day there is one relaxed meeting a week to share progress [1]. The website does not list other get-togethers; drop by Room 712 and ask current students [2].',
      src: ['#faq-h', '#steps-h'] },
    { // conference travel
      re: /(研討會|出國|國外|海外|差旅|\b(conferences?|travel\w*|trips?|abroad|overseas)\b).*(補助|支援|出錢|負擔|資助|報銷|\b(cover\w*|pay\w*|paid|fund\w*|support\w*|reimburs\w*|expens\w*|sponsor\w*)\b)|(補助|支援|出錢|負擔|資助|報銷|\b(cover|pay|fund|support|reimburse|sponsor)\b).*(研討會|出國|國外|\b(conferences?|travel\w*|trips?|abroad)\b)/i,
      zh: () => '有。網站上寫，出國發表論文和研究要用的設備都有支援[1]；支援多少網站沒寫，可以寄信問邱信瑜老師（hychiu@ncu.edu.tw）。',
      en: () => 'Yes. The website says trips to present papers abroad are supported, as is equipment for your research [1]; it does not say how much, so email Prof. Hsin-Yu Chiu (hychiu@ncu.edu.tw) for details.',
      src: ['#faq-h'] },
  ];
  // jury 21: 「老師的 email 跟辦公室在哪？」 matched 'where' first and lost the email; the contact answer gives both
  const faqHit = parts.map((s) => { const hs = faqTopics.filter((t) => t.re.test(s) && (!t.also || t.also.test(s)) && !t.not?.test(s)); return hs.find((t) => t.id === 'contact') ?? hs.at(0); });
  // the contact answer already gives both rooms: asked together with "where is the office", it answers once
  if (faqHit.some((t) => t?.id === 'contact')) faqHit.forEach((t, k) => { if (t?.id === 'where') faqHit[k] = faqHit.find((x) => x?.id === 'contact'); });
  if (!deictic && parts.length && faqHit.every(Boolean)) {
    const srcs: string[] = [];
    const answer = faqHit.map((t, k) => (en ? t!.en(parts[k]) : t!.zh(parts[k])).replace(/\[(\d)\]/g, (_, n: string) => {
      const h = t!.src[+n - 1];
      if (!srcs.includes(h)) srcs.push(h);
      return `[${srcs.indexOf(h) + 1}]`;
    })).filter((a, k, all) => all.indexOf(a) === k).join(en ? ' ' : '');
    const name: Record<string, Bi> = { '#faq-h': { zh: '加入我們 · 大家常問的', en: 'Join us · What people ask' }, '#road-h': { zh: '加入我們 · 兩年怎麼過', en: 'Join us · Two years, step by step' }, '#steps-h': { zh: '加入我們 · 三步加入', en: 'Join us · How to join' } };
    return json({ answer, mode: 'page', sources: srcs.map((h) => ({ title: name[h][en ? 'en' : 'zh'], url: J(h), text: '' })) });
  }
  // R88: "which of his courses are taught in English?" from the course list's own note (英語授課 / taught in English).
  // The model added Financial Management in E-Commerce, whose note says no such thing
  if (/英語|英文|全英|\bin english\b|\benglish[- ]taught\b|\bEMI\b/i.test(q) && /老師|教授|授課|開的課|開哪|開什麼|\bprof\w*|\bchiu\b|\bteach\w*|\btaught\b/i.test(q) && /課|授課|\b(courses?|class(?:es)?|teach\w*|taught)\b/i.test(q)) {
    let facts: Facts | null = null;
    try { facts = await loadFacts(env, origin); } catch { /* fall through to the model */ }
    if (facts?.courses?.length) {
      const cs = facts.courses, eng = cs.filter((c) => /taught in English/i.test(c.note.en));
      const all = parts.some((s) => !/英語|英文|全英|english/i.test(s) && /開哪些|教哪些|哪些課|開什麼|教什麼|\b(which|what) courses\b|\bcourses does\b/i.test(s));
      const L = en ? 'en' : 'zh';
      const item = (c: (typeof cs)[number]) => `${c.name[L]}（${c.code}，${c.note[L].replace(/，?英語授課|,? taught in English/g, '')}）`.replace(/（/g, en ? ' (' : '（').replace(/，/g, en ? ', ' : '，').replace(/）/g, en ? ')' : '）');
      const answer = en
        ? `${all ? `Prof. Chiu teaches ${cs.length} courses: ${cs.map((c) => `${c.name.en} (${c.code})`).join(', ')} [1]. ` : ''}${eng.length} of ${all ? 'them' : 'his courses'} ${eng.length === 1 ? 'is' : 'are'} marked as taught in English: ${eng.map(item).join('; ')} [1]. The course list does not mark the others as taught in English.`
        : `${all ? `邱老師開的課有 ${cs.length} 門：${cs.map((c) => `${c.name.zh}（${c.code}）`).join('、')}[1]。` : ''}${all ? '其中' : '邱老師的課裡'}標明英語授課的有 ${eng.length} 門：${eng.map(item).join('；')}[1]。其他課在課程清單上沒有標英語授課。`;
      return json({ answer, mode: 'page', sources: [{ title: en ? 'Advisor · Courses' : '指導老師 · 開的課', url: `/${lang}/advisor/#course-list`, text: eng.map((c) => `${c.code} ${c.name[L]}`).join(', ') }] });
    }
  }
  // R114: "which courses does the professor teach?" straight from the course list, so "show me where" lands on it (the
  // model's answer cited the advisor page's top, and K-meow offered no way there)
  // jury 16: a bare 「有哪些課？」 fell to the cloud model when the Spark was slow, which said the site has no courses.
  // On this site the only course list is the advisor's, so a question about courses with no other subject goes here too
  const bareCourses = /^\s*(這裡|這邊|實驗室|你們)?(有|開|教)?(哪些|什麼|幾門)課(程)?(呢|嗎)?\s*[？?]?\s*$|^\s*課程(有哪些|列表|清單)?\s*[？?]?\s*$|^\s*(what|which) (courses|classes)( are there| are offered| do you have)?\s*\??\s*$/i.test(q);
  if (!/英語|英文|全英|\bin english\b|\benglish[- ]taught\b|\bEMI\b/i.test(q) && (bareCourses || /老師|教授|邱|\bprof\w*|\bchiu\b|\badvisor\b|\bhe\b/i.test(q))
    && (bareCourses || /開(了)?(哪些|什麼|幾門)課|教(哪些|什麼|幾門)課|哪些課|課程有哪些|開的課|\b(which|what) (courses|classes)\b|\bcourses\b.*\bteach|\bteach\w*\b.*\bcourses\b/i.test(q))) {
    let facts: Facts | null = null;
    try { facts = await loadFacts(env, origin); } catch { /* fall through to the model */ }
    if (facts?.courses?.length) {
      const L = isEn ? 'en' : 'zh';
      const lv = (k: string) => facts!.courses.filter((c) => c.level === k);
      const show = (c: Facts['courses'][number]) => (isEn ? `${c.name.en} (${c.code}, ${c.note.en})` : `${c.name.zh}（${c.code}，${c.note.zh}）`);
      const ug = lv('ug'), grad = lv('grad');
      const answer = isEn
        ? `Prof. Chiu teaches ${facts.courses.length} courses [1].${ug.length ? ` Undergraduate: ${ug.map(show).join('; ')}.` : ''}${grad.length ? ` Graduate: ${grad.map(show).join('; ')}.` : ''}`
        : `邱老師開的課有 ${facts.courses.length} 門 [1]。${ug.length ? `大學部：${ug.map(show).join('；')}。` : ''}${grad.length ? `研究所：${grad.map(show).join('；')}。` : ''}`;
      return json({ answer, mode: 'page', sources: [{ title: isEn ? 'Advisor · Courses' : '指導老師 · 開的課', url: `/${lang}/advisor/#course-list`, text: facts.courses.map((c) => `${c.code} ${c.name[L]}`).join(', ') }] });
    }
  }
  // R88: "has the lab published on <topic>?" for the topics whose papers the site tags: the papers themselves, with
  // their journals and authors as written. The model dropped the Financial Management paper on the disposition effect,
  // said "couldn't find" for green finance next to the EUA paper, and gave the ESG paper's co-authors invented Chinese names
  const topics: { re: RegExp; tag: string; label: Bi }[] = [
    { re: /處分效[果應]|\bdisposition\b/i, tag: 'disposition effect', label: { zh: '處分效果', en: 'the disposition effect' } },
    { re: /\bESG\b|永續|\bsustainab\w*/i, tag: 'ESG', label: { zh: 'ESG', en: 'ESG' } },
    { re: /碳|排放|綠色|氣候|環保|\b(green|climate|environmental|carbon|emissions?|EUA)\b|\bthe environment\b/i, tag: 'carbon', label: { zh: '碳排放（歐盟碳權 EUA）', en: 'carbon emissions (EU carbon allowances, EUA)' } },
    { re: /資安|網路安全|駭客|被駭|\b(cyber\w*|hack\w*)\b/i, tag: 'cybersecurity', label: { zh: '資安事件', en: 'cybersecurity incidents' } },
    // regress 20: "Has Prof. Chiu done any insurance-related research?" was refused by the model
    { re: /保險|壽險|年金|長壽風險|死亡率|\b(insurance|insurers?|annuit\w*|longevity|mortality)\b/i, tag: 'insurance', label: { zh: '保險（死亡率連結商品）', en: 'insurance (mortality-linked products)' } },
  ];
  const topic = topics.find((t) => t.re.test(q));
  if (topic && !deictic && !/^\/(zh-tw|en)\/papers\//.test(at)
    && /論文|研究|發表|做過|題目|文章|\b(papers?|publish\w*|research\w*|stud(?:y|ies|ied)|work(?:ed)?|articles?|anything)\b/i.test(q)
    && !/成員|學生|碩士論文|碩論|比較|相比|最早|最新|比例|幾成|%|\b(members?|students?|thes[ie]s|compare\w*|versus|vs|earliest|latest|newest|oldest|most recent|share|percent\w*)\b/i.test(q)) {
    type TP = P & { tags: string[]; plain?: Bi };
    const ps = (ap as TP[]).filter((p) => p.tags.some((t) => t.toLowerCase() === topic.tag.toLowerCase())).sort((a, b) => b.year - a.year);
    if (ps.length) {
      let zhOf = new Map<string, string>([['Hsin-Yu Chiu', '邱信瑜']]);
      try { for (const m of (await loadFacts(env, origin)).members) zhOf.set(m.name.en, m.name.zh); } catch { zhOf = new Map(); }
      const by = (p: TP) => (en ? p.authors.join(', ') : p.authors.map((a) => zhOf.get(a) ?? a).join('、'));
      const where = (p: TP) => p.kind === 'working'
        ? (en ? `working paper, ${p.year}` : `工作論文，${p.year}`)
        : en ? `${p.venue}, ${p.year}${p.status === 'forthcoming' ? ', forthcoming' : ''}` : `${p.venue}，${p.year}${p.status === 'forthcoming' ? ' 年即將刊出' : ''}`;
      const one = ps.length === 1 && ps[0].plain ? ps[0].plain[en ? 'en' : 'zh'] : '';
      const answer = en
        ? `Yes: ${ps.length} ${ps.length === 1 ? 'paper' : 'papers'} on the site ${ps.length === 1 ? 'is' : 'are'} about ${topic.label.en}: ${ps.map((p, i) => `"${p.title}" by ${by(p)} (${where(p)}) [${i + 1}]`).join('; ')}.${one ? ` In short: ${one}` : ''}`
        : `有，網站上和${topic.label.zh}有關的論文有 ${ps.length} 篇：${ps.map((p, i) => `〈${p.title}〉，作者 ${by(p)}（${where(p)}）[${i + 1}]`).join('；')}。${one ? `簡單說：${one}` : ''}`
          .replace(/([一-鿿])([A-Za-z0-9])/g, '$1 $2').replace(/([A-Za-z0-9%])([一-鿿])/g, '$1 $2');
      return json({ answer, mode: 'page', sources: ps.map((p) => ({ title: p.title, url: `/${lang}/papers/${p.id}/`, text: `${p.year}${p.venue ? ` · ${p.venue}` : ''}` })) });
    }
  }
  // asked from a paper's or member's own page about that page (the suggested questions name it): that page's passages
  // lead, so "the main finding?" is answered from the paper itself, not from the research overview's one-line entry
  const own = /^\/(zh-tw|en)\/(papers|members)\/[a-z0-9-]+\/$/.test(at)
    ? ix.ps.filter((p) => p.lang === lang && p.url.split('#')[0] === at && !/引用|cite/i.test(p.section) && (deictic || q.toLowerCase().includes(p.title.split(/\s*[｜|]\s*/)[0].toLowerCase().slice(0, 12))))
    : [];
  // "this paper" with the page's own passages: answer from that page only (its findings, abstract, thesis first, related
  // lists dropped), and name the page in the question, so the model cannot borrow a neighbouring paper's or person's lines
  const rank = (p: (typeof own)[number]) => { const h = p.url.split('#')[1] ?? ''; return /pts|abs|thesis/.test(h) ? 0 : /rel-h/.test(h) ? 9 : 1; };
  // within the page, the section that shares the most two-character pieces with the question comes first
  const grams = (t: string) => { const c = t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); const g = new Set<string>(); for (let i = 0; i < c.length - 1; i++) g.add(c.slice(i, i + 2)); return g; };
  const qg = grams(q.replace(/碩論/g, '碩士論文').replace(/這篇|本篇|這份|這位|這個人|他的|她的|是什麼|什麼|在做|怎麼/g, ''));
  const hit = (p: (typeof own)[number]) => { let n = 0; for (const g of grams(p.section)) if (qg.has(g)) n += 3; for (const g of grams(p.text.slice(0, 400))) if (qg.has(g)) n++; return n; };
  const byQ = deictic && own.length ? own.filter((p) => hit(p) > 0).sort((a, b) => hit(b) - hit(a)) : [];
  const mine = deictic && own.length ? [...new Set([...own.filter((p) => rank(p) === 0), ...byQ, ...own])].filter((p) => rank(p) < 9 && p.text.length > 40).slice(0, 4) : [];
  // "what did this paper find?" on a paper page: the page's own Finding line, word for word. The model, given the
  // abstract, kept adding the textbook definition of the effect (short sellers "holding onto losing ones")
  const pts = /^\/(zh-tw|en)\/papers\/[a-z0-9-]+\/$/.test(at) && /發現|結果|結論|\b(find|finds|found|findings?|results?|conclu\w*|shows?|takeaways?)\b/i.test(q) && !/實驗室|老師|其他|另一篇|別篇|比較|相比|差異|和.{1,20}比|跟.{1,20}比|\b(compare[sd]?|comparison|versus|vs|another|differ\w*)\b|\b(lab|prof|professor|other)\b/i.test(q) ? ix.ps.find((p) => p.lang === lang && p.url === `${at}#pts-h`) : undefined;
  const finding = pts?.text.split(/\n(?:Finding|發現)\n/)[1]?.split('\n')[0]?.trim();
  if (pts && finding) {
    const intro = lang === 'en' ? 'In short: ' : '簡單說：';
    const tail = lang === 'en' ? ' The abstract on this page has the details.' : '細節在本頁的摘要。';
    return json({ answer: lang === 'en' ? `${intro}${finding} [1]${tail}` : `${intro}${finding}[1]${tail}`, mode: 'page', sources: [{ title: `${pts.title.split(/\s*[｜|]\s*/)[0]} · ${pts.section}`, url: pts.url, text: finding.slice(0, 220) }] });
  }
  // an unfilled member page has no passages at all: "his thesis?" there must not be answered with someone else's
  if (deictic && /^\/(zh-tw|en)\/(papers|members)\/[a-z0-9-]+\/$/.test(at) && !mine.length) {
    const answer = /\/members\//.test(at)
      ? (lang === 'en' ? 'This member has not filled in their page yet, so the website does not have this information.' : '這位成員的頁面還沒填寫，網站上沒有這項資料。')
      : (lang === 'en' ? 'The website does not say. Please email Prof. Hsin-Yu Chiu (hychiu@ncu.edu.tw).' : '網站上沒有寫，建議寄信問邱信瑜老師（hychiu@ncu.edu.tw）。');
    return json({ answer, mode: 'page', sources: [] });
  }
  const noThesis = mine.length > 0 && /碩論|碩士論文|thesis/i.test(q) && !own.some((p) => /thesis/.test(p.url));
  // "how does this compare with the other paper?" on a paper page: this paper's Finding row and those of the papers in the
  // same research area (the sidebar's 行為財務・3 篇 list), ranked by the words they share with the question. Search alone
  // picked the option-pricing paper for "the options-market paper", or found nothing and said the site had no such paper
  const cmp = /^\/(zh-tw|en)\/papers\/[a-z0-9-]+\/$/.test(at) && /比較|相比|另一篇|別篇|那篇|和.{1,20}比|跟.{1,20}比|[和跟與].{1,20}(?:的)?(?:關係|關聯)|其他.{0,4}論文.{0,8}(?:不同|差異|差別)|\b(compare[sd]?|comparison|contrast\w*|relates? to|relationship (?:with|between|to)|versus|vs|another|differ\w*|other papers?|the others|stacks? up|relative to|better than|worse than)\b/i.test(q);
  const area = cmp ? ix.ps.find((p) => p.lang === lang && p.url === `${at}#rel-h`)?.section : undefined;
  const sibs = area ? [...new Set(ix.ps.filter((p) => p.lang === lang && p.section === area && /#rel-h$/.test(p.url)).map((p) => p.url.split('#')[0]))].filter((u) => u !== at) : [];
  // a paper's Finding row; a forthcoming or working paper has none, so its one-sentence summary, or its title block
  const pr = (u: string) => ix.ps.find((p) => p.lang === lang && p.url === `${u}#pts-h`) ?? ix.ps.find((p) => p.lang === lang && p.url === `${u}#plain-h`) ?? ix.ps.find((p) => p.lang === lang && p.url === u && !!p.section);
  const paperPages = cmp ? [...new Set(ix.ps.filter((p) => p.lang === lang && /^\/(zh-tw|en)\/papers\/[a-z0-9-]+\/#?/.test(p.url)).map((p) => p.url.split('#')[0]))] : [];
  // which other paper the question names: Latin words (P2P, options, beta) and Chinese word pairs it shares with a
  // paper's title or its Finding row, across every paper on the site; same-area papers break ties
  const STOP = new Set('how does did this that with the and are was were what which paper papers study compare compared comparison results result findings finding than about differ different difference from between versus another other one lab its their your'.split(' '));
  const qw = [...new Set(q.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [])].filter((w) => !STOP.has(w) && w.length >= (/\d/.test(w) ? 2 : 3));
  const qz = q.replace(/這篇|那篇|另一篇|別篇|論文|比較|起來|有什麼|什麼|不同|差異|相比|和|跟|與|比|呢|的|嗎|？|\?/g, ' ');
  const zg = new Set<string>(); for (const run of qz.match(/[\u4e00-\u9fff]{2,}/g) ?? []) for (let k = 0; k < run.length - 1; k++) zg.add(run.slice(k, k + 2));
  const named = (p: { title: string; text: string }) => { const hay = `${p.title} ${p.text.slice(0, 500)}`.toLowerCase(); let n = 0; for (const w of qw) if (hay.includes(w)) n += 2; for (const g of zg) if (hay.includes(g)) n++; return n; };
  const others = cmp ? paperPages.filter((u) => u !== at).map(pr).filter((p): p is NonNullable<typeof p> => !!p).map((p) => ({ p, n: named(p) + (sibs.includes(p.url.split('#')[0]) ? 0.5 : 0) })).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).filter((x, _, all) => x.n >= all[0].n * 0.75).slice(0, 2).map((x) => x.p) : [];
  const self = cmp ? pr(at) : undefined;
  // a comparison that names no paper we can find: ask which one, offering the same-area papers, never "the site has none"
  if (cmp && self && !others.length) {
    // R76: say what this paper found first, then ask which one to compare with
    const own1 = self.text.split(/\n(?:Finding|發現)\n/)[1]?.split('\n')[0]?.trim();
    const opts = sibs.slice(0, 3).map(pr).filter((p): p is NonNullable<typeof p> => !!p).map((p) => `「${p.title.split(/\s*[｜|]\s*/)[0]}」`);
    const answer = lang === 'en'
      ? `${own1 ? `This paper found: ${own1} ` : ''}Which paper would you like to compare it with?${opts.length ? ` Papers in the same area: ${opts.join(', ').replace(/[「」]/g, '"')}.` : ''} You can also give me a title or a keyword.`
      : `${own1 ? `這篇的發現是：${own1.replace(/[。.]$/, '')}。` : ''}你想和哪一篇比？${opts.length ? `同一個研究方向的有 ${opts.join('、')}。` : ''}也可以直接給我標題或關鍵字。`;
    return json({ answer, mode: 'page', sources: [] });
  }
  const versus = self ? [self, ...others].slice(0, 4) : [];
  if (versus.length > 1) q = `${q}（${lang === 'en' ? 'this page is: ' : '本頁是：'}${versus[0].title.split(/\s*[｜|]\s*/)[0]}${lang === 'en' ? '. Use only the findings as written; no textbook definitions' : '。只用資料裡寫的發現，不要補上名詞的一般定義'}）`;
  // "what did the lab do in 2025?": that year's sections of the history page, which list every paper, thesis, grant and award
  const yq = q.match(/(20[12]\d)/);
  const yearPs = yq && /publish|paper|did|do |happen|work|做了|做過|發表|成果|有什麼|哪些|論文/i.test(q) ? ix.ps.filter((p) => p.lang === lang && /\/history\/$/.test(p.url) && p.section === yq[1]).slice(0, 4) : [];
  if (yearPs.length) q += lang === 'en' ? ` (These are the history page's entries for ${yq![1]}: answer from them, and only about the kinds of entries the question asks for.)` : `（以下是沿革頁 ${yq![1]} 年的紀錄：照它回答，只回答問題問的那類紀錄）`;
  // "any related papers?" on a paper page: the sidebar list of the same research area
  const relPs = !cmp && /^\/(zh-tw|en)\/papers\/[a-z0-9-]+\/$/.test(at) && /相關|類似|同類|同領域|同方向|其他.{0,6}論文|\b(related|similar|more like|other papers?|same area)\b/i.test(q) ? ix.ps.filter((p) => p.lang === lang && p.url === `${at}#rel-h`).slice(0, 3) : [];
  if (relPs.length) q += lang === 'en' ? ' (The list below is the other papers in the same research area as this page: name two to four of them by title and say they share this area; do not judge them unrelated.)' : '（下面是和本頁同屬一個研究方向的論文清單：照標題列出其中二到四篇，說它們和本篇同屬這個方向，不要判斷成不相關）';
  // "which members work on X?": only members whose own page mentions it, one passage each, so the answer can cite each
  // person (R71: all 12 members were given the same invented line, citing only the research page)
  const memberQ = /哪些成員|哪位成員|有成員|有沒有成員|誰.{0,8}(研究|做|寫)|成員.{0,8}(誰|哪些|有沒有)|\b(which|any) (lab )?members?\b|\bwho in the lab\b|\bwhich students?\b/i.test(q);
  const memberPs: typeof own = [];
  if (memberQ) {
    const seen = new Set<string>();
    for (const p of search(ix, q, lang, 30)) {
      const m = p.url.match(/^\/(?:zh-tw|en)\/members\/([a-z0-9-]+)\//);
      if (m && !seen.has(m[1])) { seen.add(m[1]); memberPs.push(p); }
      if (memberPs.length >= 5) break;
    }
    if (memberPs.length) q += lang === 'en' ? ' (Name only the members whose own entry below mentions this, each with its citation; leave out everyone else.)' : '（只列出下面資料裡自己那一段有寫到這件事的成員，每人附出處；資料沒寫到的成員不要列）';
  }
  // the page the reader is on comes first: its two passages sharing the most words with the question (synonyms included).
  // R72: "banking background" on the advisor page, whose career list names Yuanta Bank, came back "couldn't find"
  let qx = q.toLowerCase(); for (const [re, en] of TERMS) if (re.test(qx)) qx += ` ${en}`;
  const qxw = [...new Set(qx.match(/[a-z0-9]{3,}/g) ?? [])].filter((w) => !STOP.has(w));
  const qxz = new Set<string>(); for (const run of qx.match(/[\u4e00-\u9fff]{2,}/g) ?? []) for (let k = 0; k < run.length - 1; k++) qxz.add(run.slice(k, k + 2));
  const onPage = (p: { text: string; section: string }) => { const t = `${p.section} ${p.text}`.toLowerCase(); let n = 0; for (const w of qxw) if (t.includes(w)) n += 2; for (const g of qxz) if (t.includes(g)) n++; return n; };
  const pageFirst = at && !/^\/(zh-tw|en)\/papers\//.test(at) ? ix.ps.filter((p) => p.lang === lang && p.url.split('#')[0] === at && !/引用|cite/i.test(p.section)).map((p) => ({ p, n: onPage(p) })).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.p) : [];
  // a page short enough to read whole (advisor, join, collaboration, home, members: 0.6–5.4k characters) goes in whole,
  // in 1,400-character pieces the Spark service accepts; picking two passages by shared words missed whatever the reader
  // phrased differently (R73: 11 of 20 questions about the page being read came back "couldn't find")
  const pageAll: typeof own = [];
  // R75: paper and member pages too (36 pages, 4.1k characters at most): a paper page asked 'which country?' was
  // answered from the home page, a member page's award list came back 'not on the site'. Their related-papers list stays
  // out, so the model cannot borrow a neighbouring paper's lines
  if (at) {
    const ps = ix.ps.filter((p) => p.lang === lang && p.url.split('#')[0] === at && !/引用|cite/i.test(p.section) && !/#rel-h$/.test(p.url));
    if (ps.length && ps.reduce((n, p) => n + p.text.length, 0) <= 7000) {
      // R109 (blind jury: the source said only "this page"): each piece is named and linked by the section in it that
      // shares the most words with the question (one with an anchor), so the citation lands on that part of the page
      let buf = '', head: (typeof ps)[number] | null = null, best = 0;
      const flush = () => {
        if (buf) pageAll.push({ ...ps[0], ...(head ?? {}), url: head?.url ?? at, section: head?.section ?? (lang === 'en' ? 'This page' : '本頁'), text: buf.trim() });
        buf = ''; head = null; best = 0;
      };
      for (const p of ps) {
        const piece = `${p.text}\n\n`;
        if (buf.length + piece.length > 1400) flush();
        // the page's own heading is not a section: "IFA Lab 智能金融分析實驗室 · 智能金融 分析實驗室" said the name twice
        const isTitle = p.title.replace(/\s/g, '').includes(p.section.replace(/\s/g, ''));
        const n = p.url.includes('#') && p.section && !isTitle ? onPage(p) : 0;
        if (n > best) { best = n; head = p; }
        buf += piece.slice(0, 1400);
      }
      flush();
    }
  }
  const withPage = (list: typeof own) => [...pageFirst, ...list.filter((h) => !pageFirst.includes(h))].slice(0, 6);
  const onIndex = /^\/(zh-tw|en)\/members\/$/.test(at) && pageAll.length <= 2;
  // R75: "who are the founding members?" there named four of the five: go through every cohort
  if (/^\/(zh-tw|en)\/members\/$/.test(at) && /誰|哪些|哪幾|哪位|\b(who|which)\b/i.test(q)) q += lang === 'en' ? ' (Go through every cohort below and list every member who fits, with none left out.)' : '（逐屆看完下面每一位成員，符合的全部列出，不要漏）';
  const cohortQ = /^\/(zh-tw|en)\/members\/$/.test(at) && /屆|cohort|graduat|畢業/i.test(q) && pageAll.length > 0 && pageAll.length <= 2;
  const hits = memberPs.length ? (onIndex ? [...pageAll, ...memberPs].slice(0, 6) : memberPs) : yearPs.length ? yearPs : relPs.length ? relPs : versus.length > 1 ? versus : mine.length ? (pageAll.length && pageAll.length <= 4 && !noThesis ? pageAll : noThesis ? mine.filter((p) => !/^(論文|papers)$/i.test(p.section)) : mine) : (cohortQ ? pageAll : pageAll.length && pageAll.length <= 5 ? [...pageAll, ...search(ix, q, lang).filter((h) => h.url.split('#')[0] !== at).slice(0, 6 - pageAll.length)] : withPage([...own.slice(0, 2), ...search(ix, q, lang).filter((h) => !own.includes(h))].slice(0, 5)));
  // a paper page found by search brings its Finding row along: given only the abstract or a related-papers line, the
  // model said an options paper "does not state its conclusions"
  for (let k = 0; k < hits.length && hits.length < 7; k++) {
    const m = hits[k].url.match(/^(\/(?:zh-tw|en)\/papers\/[a-z0-9-]+\/)/);
    const f = m && !mine.length ? ix.ps.find((p) => p.lang === lang && p.url === `${m[1]}#pts-h`) : undefined;
    if (f && !hits.includes(f)) hits.splice(k + 1, 0, f);
  }
  // a current student's page has papers but no thesis yet; without this the model calls the first paper the thesis
  if (noThesis) q += lang === 'en' ? " (This page has no master's thesis section; the papers listed are not the thesis.)" : '（這一頁沒有碩士論文段落，列出的論文不是碩論）';
  if (mine.length) q = `${q}（${lang === 'en' ? 'about: ' : '指的是：'}${mine[0].title.split(/\s*[｜|]\s*/)[0]}）`;
  // the page's own name: the title before its first separator (the home page's long SEO title included)
  const page = (t: string) => t.split(/\s*[｜|]\s*/)[0];
  const sources = hits.map((p) => ({
    title: p.section && p.section !== page(p.title) ? `${page(p.title)} · ${p.section}` : page(p.title),
    // the citation block is not where the content is: point at the page itself
    url: p.url.replace(/#cite-h$/, ''),
    text: p.text.slice(0, 220),
  }));
  // a Chinese name the answer gives must be one the site has: a member's, the advisor's, or one in the passages
  const zhNames = new Set<string>(['邱信瑜', '江彌修', '許育進', '鄭明松']);
  try { for (const m of (await loadFacts(env, origin)).members) zhNames.add(m.name.zh); } catch { /* names from the passages only */ }
  const coAuthors = [...new Set(ap.flatMap((p) => p.authors))];
  const names = (t: string) => enNamesBack(t, coAuthors, (zh) => zhNames.has(zh) || hits.some((p) => p.text.includes(zh)));
  if (dataOnly) return json({ mode: 'none' });
  // 1) the lab's Spark, when a model is running there. The model is shared with the rest of the lab; when its slots
  //    are all busy an answer queued for 70-90 s (11/29). So: give the Spark 4 s (R101: it was busy for every question on 11/29, and the 10 s wait made the slowest answer 25 s); after that, Workers AI answers too,
  //    and whichever answers first is sent.
  let sparkMode = '';
  const spark: Promise<Response | null> = !env.ASK ? Promise.resolve(null) : (async () => {
    try {
      const r = await env.ASK!.fetch('https://ask/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, lang, passages: hits.map(({ title, section, text }) => ({ title, section, text })) }),
      });
      const a = (await r.json()) as { answer?: string; mode?: string; model?: string; kept?: number; extra?: { title: string; url: string; text: string }[] };
      // rows the model fetched with its query tools (papers, theses, members, history, courses) are numbered after the passages
      // the service puts the query rows first and keeps `kept` of the passages: number the sources the same way
      const rows = (a.extra ?? []).filter((x) => typeof x?.url === 'string' && x.url.startsWith('/')).slice(0, 6).map((x) => ({ title: String(x.title).slice(0, 80), url: x.url, text: String(x.text).slice(0, 220) }));
      const all = rows.length ? [...rows, ...sources.slice(0, a.kept ?? sources.length)] : sources;
      // a member's Chinese name the tools returned is real even when no passage carries it: the member pages' titles do
      const known = ix.ps.filter((p) => p.lang === 'zh-tw' && /^\/zh-tw\/members\/[a-z0-9-]+\/$/.test(p.url)).map((p) => ({ text: p.title }));
      if (a.answer) return json({ answer: cite(names(realNames(a.answer, [...hits, ...known])), all.length), mode: 'llm', via: 'spark', sources: all });
      sparkMode = a.mode ?? '';
    } catch { /* tunnel down: fall through */ }
    return null;
  })();
  // 2) Workers AI, up to the daily cap: at once when the Spark has no answer, or alongside it once the Spark is slow
  const cloud = async () => {
    const answer = await cloudAnswer(env, q, lang as 'zh-tw' | 'en', hits);
    return answer ? json({ answer: cite(names(realNames(answer, hits)), sources.length), mode: 'llm', via: 'cloud', sources }) : null;
  };
  const SLOW = Symbol('slow');
  const first = await Promise.race([spark, new Promise<typeof SLOW>((res) => setTimeout(() => res(SLOW), 4000))]);
  if (first instanceof Response) return first;
  if (first === SLOW) {
    // R102: one answer took 33 s on the cloud side. Wait at most 10 s more (14 s in all), then send the passages
    const cap = new Promise<null>((res) => setTimeout(() => res(null), 10000));
    const either = await Promise.race([Promise.any([spark, cloud()].map((x) => x.then((r) => r ?? Promise.reject(new Error('none'))))).catch(() => null), cap]);
    if (either) return either;
    // R103: out of time, not out of reach: the sheet says so instead of "can't reach K-meow's brain"
    if (!sparkMode) sparkMode = 'slow';
  } else {
    const c = await cloud();
    if (c) return c;
  }
  // 3) the matching passages only
  return json({ answer: '', mode: sparkMode === 'warming' ? 'warming' : sparkMode === 'slow' ? 'slow' : 'search', sources });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // one copy of every page: plain http moves to https for good
    if (url.protocol === 'http:') { url.protocol = 'https:'; return Response.redirect(url.href, 301); }
    if (url.pathname === '/api/ask') return ask(req, env);
    // the asset server would answer /zh-tw/members with a temporary 307; search engines want a permanent move
    if (!url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname)) { url.pathname += '/'; return Response.redirect(url.href, 301); }
    const res = await env.ASSETS.fetch(req);
    // the asset server sends HTML as bare text/html; say the encoding in the header too (the page's <meta charset> only
    // counts once the first bytes are read)
    if (res.headers.get('Content-Type') === 'text/html') {
      const out = new Response(res.body, res);
      out.headers.set('Content-Type', 'text/html; charset=utf-8');
      return out;
    }
    return res;
  },
};
