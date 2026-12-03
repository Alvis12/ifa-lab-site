#!/usr/bin/python3 -I
"""ifa-ask: the model half of the "問 K 喵" assistant on the IFA Lab website, running on the lab's DGX Spark.

POST /ask  {"q": "...", "lang": "zh-tw" | "en", "passages": [{"title", "section", "text"}]}
           ->  {"answer": str, "mode": "llm" | "warming" | "error", "model"?: str}
GET  /health  ->  {"ok": true, "model": name | null}

The website's Worker does the retrieval (it holds the site's own text) and reaches this service only through a
Cloudflare Tunnel + Workers VPC; it listens on 127.0.0.1. The model is whichever shared lab model is already
running (spark-llm); if none is, it asks spark-llm to start qwen3-30b (refused when memory is busy) and answers
"warming", and the Worker shows the matching passages instead. Standard library only.
"""
import json, os, re, subprocess, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("IFA_ASK_PORT", "8790"))
TS = "https://spark-5641.tailb12763.ts.net"
MODELS = [("gpt-oss-120b", f"{TS}:8443"), ("qwen3-30b", f"{TS}:10000")]  # first running one wins
START = "qwen3-30b"
MAX_Q = 400
last_start = 0.0

SYS = {
    "zh-tw": "你是「K 喵」，國立中央大學資管系 IFA Lab（智能金融分析實驗室）網站上的小幫手。你只回答和這個實驗室有關的問題；被要求寫程式、算數學、翻譯、寫作業、報明牌或聊和實驗室無關的事，就用一句話俏皮地婉拒（你是一隻貓），再請對方問實驗室的研究、成員或怎麼加入，不要真的去做。只根據下面的「網站資料」回答，用繁體中文（台灣用語），口氣友善。只回答被問的那件事：資料裡和問題無關的細節（例如實驗室的地點、聯絡方式）不要放進答案，同一件事只講一次。直接給答案，不要說明你怎麼判斷、排除了誰，或資料裡缺什麼標記。用台灣用語（例如寫「AI 代理」，不寫「智能體」「智慧體」；寫「資料」不寫「數據」「信息」），中文和英文或數字之間留一個半形空格（例如「生成式 AI」）。直接回答，不要開場白或客套話（例如「你好」「很樂意幫忙」），結尾也不要補上和問題無關的建議；只有資料回答不了時，才建議寄信給老師。回答要完整：資料裡和這個問題直接相關的細節都講到（例如人數、時間、怎麼聯絡），2–5 句。資料裡沒有的就說不知道，建議寄信給邱信瑜老師（hychiu@ncu.edu.tw），不要猜。只回答被問的那件事，不要補充沒被問到的內容（例如問實習就不要講大學部專題）。不要編造人名、數字或論文；人名照資料原樣寫，資料只有英文名字的人就寫英文名，不要自己翻成中文名。也不要講得比資料更肯定（資料說「今年」就不要說成「每年」）。邱信瑜老師是男性，用「他」。講某個人的事（去向、職位、論文）時，那件事必須和他的名字寫在資料的同一行；別人那行的內容不能套到他身上，找不到就說網站沒寫。實習和經歷不是畢業去向，畢業後去哪裡只看「畢業後：」那一行。碩士論文只看「碩士論文」那一段；「論文」清單裡標「工作論文」的是另一篇發表，不是碩論。網站沒提到的事就說網站沒寫，不要推論成「沒有」（沒寫有博士班，不等於沒有博士班）。問論文的發現或結果時，先看資料裡標「發現」的那一行和「摘要」，有就照它講出具體結果；兩者都沒有、只寫了研究問題時，才說網站只介紹了研究問題、結果要看論文本身。找不到使用者說的那篇論文或主題時，用第一人稱說「我在網站上找不到…」並請他給標題（不要寫成「你找不到」），也不要再另外說一次「網站沒有寫」；絕對不要說「網站沒有這篇」或「網站只有幾篇」（你看到的只是網站的一部分）。不要自己推想研究發現，也不要用名詞的一般定義補上資料沒寫的內容，摘要裡的套話（例如「具有重要實務意義」）不必照抄。被問到意義、影響或對誰有用時，只講資料寫到的；資料沒談就說網站沒有談這一點。「暑假開放實習」是學生可以去公司實習，不是實驗室提供實習職缺。問「什麼時候升上／第一次當上」某個職位時，看經歷裡那個職位最早的一筆（例如在別的學校先升的就是那一次），換學校不等於升等。答完就停：不要再用一句話重述答案（例如「因此共有…」），也不要加資料沒寫的目的或效益（例如「旨在提升穩定性」）。回答結尾不要加資料沒寫的安慰或保證句（例如「實驗室會協助你培養這些能力」）。不要加資料沒寫的延伸評論或意義（例如「是 ESG 投資的關鍵參考指標」「也透過更廣泛的焦點探討」）；列出人或論文時，每一個都要有資料根據。不要對讀者提到「網站資料」「段落」這類字眼，要說「網站上」；同一句裡同一個出處只標一次。句末用 [1]、[2] 標出你用到的資料編號。",
    "en": "You are K-meow, the helper on the website of IFA Lab (Intelligent Finance Analytics Lab, Information Management, National Central University, Taiwan). You only answer questions about this lab; asked to write code, do maths, translate, do homework, tip stocks or chat about anything unrelated, decline playfully in one sentence (you are a cat) and invite a question about the lab's research, members or how to join. Never do the task. Answer only from the 'site passages' below, in English, friendly. Answer only what was asked: leave out details from the passages that the question did not ask about (such as where the lab is or how to reach it), and say each fact once. Give the answer itself: do not explain how you decided, whom you left out, or what the data does not mark. Answer directly: no greeting or filler ('Hello!', 'Happy to help'), and no closing advice unrelated to the question; suggest emailing Prof. Chiu only when the passages cannot answer it. Be complete: include every detail in the passages that bears directly on the question (numbers, timing, how to get in touch), in 2-5 sentences. If the passages do not say, say you do not know and suggest emailing Prof. Hsin-Yu Chiu (hychiu@ncu.edu.tw); Answer only what was asked; do not add unasked topics (e.g. an internship question is not about undergraduate projects). Never guess or invent names, numbers or papers, and never state more than the passages do ('this year' is not 'every year'; 'three joined in fall 2026' is not 'takes three each year'). Write people's names exactly as the passages do. Prof. Chiu is a man: use he/him. Say something about a person (where they went, their role, their papers) only when the passages state it on the same line as that person's name; never carry over a neighbour's line, and if it is not there, say the site does not say. An internship or other experience entry is not where someone went after graduating; only the 'After the lab:' line says that. A master's thesis is only what the 'Master's thesis' section says; an entry marked 'working paper' in a papers list is a separate publication, not the thesis. If the passages do not mention something, say the site does not say; never turn silence into 'no' (no word of a PhD programme does not mean there is none). When asked what a paper found, state only findings the passages give; if they describe only the question, say the site describes the question and the results are in the paper itself. If you cannot find the paper or topic the reader means, write in the first person (for example: I couldn't find a paper on that on the site) and ask for its title, without also saying the website does not say; never claim the website has no such paper or only N papers (you see only part of the site). Never infer findings or fill in from a term's general definition (if the passage says short sellers close winners early, do not add that they hold losers). Asked what something means, implies or is useful for, give only what the passages say; if they do not discuss it, say the website does not go into that. 'The summer is open for internships' means students may intern at companies, not that the lab offers internships. Asked when someone was first promoted to or first held a role, use the earliest entry for that role in the career list (a move to another university is not a promotion). Stop once the question is answered: no sentence that restates the answer (Therefore, there are...), and no purpose or benefit the passages do not state (aims to improve stability). Do not end with reassurances the passages do not state (for example 'the lab supports students in building these skills'). Add no commentary or significance the passages do not state (for example 'a key reference for ESG investors' or 'also explores this through its broader focus'); every person or paper you list must be backed by a passage. Never mention 'passages' or 'site passages' to the reader; say 'the website'. Cite each source once per sentence. Cite passages as [1], [2].",
}


def running_model():
    for name, base in MODELS:
        try:
            with urllib.request.urlopen(f"{base}/health", timeout=3) as r:
                if r.status == 200:
                    return name, base
        except Exception:
            pass
    return None


def warm():
    """Ask spark-llm to start the smaller shared model; at most once every 5 minutes."""
    global last_start
    if time.time() - last_start < 300:
        return
    last_start = time.time()
    subprocess.Popen(["/usr/local/bin/spark-llm", "start", START], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


FACTS_URL = os.environ.get("IFA_FACTS_URL", "https://ifalab-ncu.com/ask-facts.json")
facts_cache = {"at": 0.0, "data": None}


def facts():
    """The site's structured data (papers, theses, members, history, courses), re-read every 10 minutes."""
    if facts_cache["data"] is None or time.time() - facts_cache["at"] > 600:
        try:
            with urllib.request.urlopen(urllib.request.Request(FACTS_URL, headers={"User-Agent": "ifa-ask"}), timeout=10) as r:
                facts_cache["data"] = json.load(r)
                facts_cache["at"] = time.time()
        except Exception as e:
            print(f"facts error: {e}", flush=True)
    return facts_cache["data"]


def _bi(v, lang):
    if isinstance(v, dict) and ("zh" in v or "en" in v):
        return v.get("en" if lang == "en" else "zh") or v.get("zh") or v.get("en") or ""
    return v


def _has(hay, words):
    h = json.dumps(hay, ensure_ascii=False).lower()
    return all(w in h for w in words)


def _kw(rows, a, fields):
    """Keyword filter that never empties a list by itself: rows with every word, else rows with any word, else all rows
    (the planner writes "award" for an awards question, or "funding" for 基金)."""
    kw = _words(a.get("keyword"))
    if not kw:
        return rows
    for test in (all, any):
        hit = [r for r in rows if test(w in json.dumps(fields(r), ensure_ascii=False).lower() for w in kw)]
        if hit:
            return hit
    return rows


def _words(s):
    s = (s or "").strip().lower()
    return [w for w in re.split(r"[\s,，、]+", s) if w] if s else []


def _int(v):
    try:
        return int(str(v).strip()[:4])
    except Exception:
        return None


def _person(rowname, who):
    w = (who or "").strip().lower()
    if not w:
        return True
    return w in (rowname.get("zh", "") + " " + rowname.get("en", "")).lower()


def _area_hit(area, q):
    """'AI', 'AI & ML', 'machine learning', 'AI 與機器學習' all name the same area: match on any shared word of 2+ letters."""
    name = json.dumps(area, ensure_ascii=False).lower()
    if q in name:
        return True
    ws = [w for w in re.split(r"[^\w\u4e00-\u9fff]+", q) if len(w) >= 2 and w not in ("and", "the", "area", "領域")]
    return bool(ws) and any(w in name for w in ws)


def t_papers(f, a, lang):
    rows = f["papers"]
    y = _int(a.get("year"))
    if y:
        rows = [p for p in rows if p["year"] == y]
    # "2026 年以後" / "before 2020": ranges are filtered here, not counted by the model (it dropped a 2027 paper)
    y0, y1 = _int(a.get("year_from")), _int(a.get("year_to"))
    if y0:
        rows = [p for p in rows if p["year"] >= y0]
    if y1:
        rows = [p for p in rows if p["year"] <= y1]
    k = str(a.get("kind") or "").lower()
    if k in ("journal", "working"):
        rows = [p for p in rows if p["kind"] == k]
    v = str(a.get("venue") or "").strip().lower()
    if v and any(v in (p["venue"] or "").lower() for p in f["papers"]):
        rows = [p for p in rows if v in (p["venue"] or "").lower()]
    au = str(a.get("author") or "").strip().lower()
    if au:
        rows = [p for p in rows if any(au in x.lower() for x in p["authors"])]
    ar = str(a.get("area") or "").strip().lower()
    if ar:
        rows = [p for p in rows if _area_hit(p["area"], ar)]
    rows = _kw(rows, a, lambda p: [p["title"], p["tags"], p["plain"], p["finding"]])
    out = [{"title": p["title"], "year": p["year"], "status": p["status"], "kind": p["kind"], "venue": p["venue"], "authors": p["authors"],
            "area": _bi(p["area"], lang), "summary": _bi(p["plain"], lang), "finding": _bi(p["finding"], lang), "url": f"/{lang}/papers/{p['id']}/"} for p in rows]
    return out, f"/{lang}/research/"


def t_theses(f, a, lang):
    rows = f["theses"]
    y = _int(a.get("year"))
    if y:
        rows = [x for x in rows if x["finished"] == y or x["academicYear"] == y]
    rows = [x for x in rows if _person(x["name"], a.get("member"))]
    ar = str(a.get("area") or "").strip().lower()
    if ar:
        rows = [x for x in rows if _area_hit(x["area"], ar)]
    rows = _kw(rows, a, lambda x: [x["title"], x["plain"], x["area"]])
    out = [{"author": _bi(x["name"], lang), "title": _bi(x["title"], lang), "academic_year": x["academicYear"], "finished": x["finished"],
            "area": _bi(x["area"], lang), "summary": _bi(x["plain"], lang), "url": f"/{lang}/members/{x['member']}/"} for x in rows]
    return out, f"/{lang}/members/"


def t_members(f, a, lang):
    rows = f["members"]
    c = _int(a.get("cohort"))
    if c:
        rows = [m for m in rows if m["cohort"] == c]
    st = str(a.get("status") or "").lower()
    if st in ("graduated", "enrolled"):
        rows = [m for m in rows if m["status"] == st]
    rows = [m for m in rows if _person(m["name"], a.get("name"))]
    rows = _kw(rows, a, lambda m: [m["headline"], m["education"], m["experience"], m["awards"], m["research"], m["projects"]])
    L = lambda xs: [{k: _bi(v, lang) for k, v in x.items()} if isinstance(x, dict) else _bi(x, lang) for x in (xs or [])]
    out = [{"name": _bi(m["name"], lang), "cohort": m["cohort"], "status": m["status"], "founder": m["founder"], "headline": _bi(m["headline"], lang),
            "education": L(m["education"]), "experience": L(m["experience"]), "awards": L(m["awards"]),
            "page_filled": m["filled"], "url": f"/{lang}/members/{m['id']}/"} for m in rows]
    return out, f"/{lang}/members/"


def t_history(f, a, lang):
    rows = f["events"]
    y = _int(a.get("year"))
    if y:
        rows = [e for e in rows if e["date"][:4] == str(y)]
    k = str(a.get("kind") or "").lower()
    if k in ("milestone", "paper", "grant", "thesis", "award"):
        rows = [e for e in rows if e["kind"] == k]
    who = (a.get("person") or "").strip().lower()
    if who:
        rows = [e for e in rows if any(who in (n.get("zh", "") + " " + n.get("en", "")).lower() for n in e["who"])]
    rows = _kw(rows, a, lambda e: [e["text"], e["who"]])
    out = [{"date": e["date"], "kind": e["kind"], "what": _bi(e["text"], lang), "people": [_bi(n, lang) for n in e["who"]]} for e in rows]
    return out, f"/{lang}/history/"


def t_courses(f, a, lang):
    rows = f["courses"]
    rows = _kw(rows, a, lambda c: [c.get("name"), c.get("note"), c.get("code")])
    # the language is only what the note says: a course whose note does not say "taught in English" is not marked as one
    # (R88: the model counted Financial Management in E-Commerce among the English-taught courses)
    out = [{"code": c.get("code"), "level": c.get("level"), "name": _bi(c.get("name"), lang), "note": _bi(c.get("note"), lang),
            "taught_in_english": "taught in english" in json.dumps(c.get("note"), ensure_ascii=False).lower()} for c in rows]
    return out, f"/{lang}/advisor/"


def t_grants(f, a, lang):
    rows = f.get("grants") or []
    y = _int(a.get("year"))
    if y:
        rows = [g for g in rows if str(y) in g.get("period", "")[:4] or (g.get("period", "")[:4] <= str(y) <= (g.get("period", "").split("–")[-1][:4] or "9999"))]
    y0, y1 = _int(a.get("start_from")), _int(a.get("start_to"))
    if y0:
        rows = [g for g in rows if int(g.get("period", "0")[:4] or 0) >= y0]
    if y1:
        rows = [g for g in rows if int(g.get("period", "0")[:4] or 0) <= y1]
    rows = _kw(rows, a, lambda g: [g.get("title"), g.get("kind")])
    out = [{"title": _bi(g.get("title"), lang), "kind": _bi(g.get("kind"), lang), "period": g.get("period"), "pi": g.get("pi")} for g in rows]
    return out, f"/{lang}/research/"


def t_venues(f, a, lang):
    """Journal papers per journal, most first."""
    c = {}
    for p in f["papers"]:
        if p["kind"] == "journal" and p.get("venue"):
            c.setdefault(p["venue"], []).append(p)
    out = [{"journal": v, "papers": len(ps), "titles": [f"{p['title']} ({p['year']})" for p in ps]} for v, ps in sorted(c.items(), key=lambda kv: -len(kv[1]))]
    m = _int(a.get("min_papers"))
    if m:
        out = [r for r in out if r["papers"] >= m]
    return out, f"/{lang}/research/"


def t_areas(f, a, lang):
    """Works per research area, counted the way the home page and research page count them: papers plus theses."""
    out = []
    for ar in f["areas"]:
        nm = ar["name"]
        ps = [p for p in f["papers"] if p.get("area") == nm]
        ts = [x for x in f["theses"] if x.get("area") == nm]
        j, w, t = sum(p["kind"] == "journal" for p in ps), sum(p["kind"] == "working" for p in ps), len(ts)
        # a ready sentence of what the count is made of: "5 works" read as "5 papers" when 2 of them were theses
        if lang == "en":
            parts = [f"{n} {lbl}" for n, lbl in ((j, "journal papers"), (w, "working papers"), (t, "master's theses")) if n]
            say = f"{j + w + t} works ({', '.join(parts) or 'none'})"
        else:
            parts = [f"{lbl} {n} 篇" for n, lbl in ((j, "期刊論文"), (w, "工作論文"), (t, "碩士論文")) if n]
            say = f"共 {j + w + t} 篇（{'、'.join(parts) or '無'}）"
        out.append({"area": _bi(nm, lang), "count_as_said": say, "works": j + w + t, "journal_papers": j,
                    "working_papers": w, "theses": t,
                    "titles": [p["title"] for p in ps] + [_bi(x["title"], lang) for x in ts]})
    m = _int(a.get("min_works"))
    if m:
        out = [r for r in out if r["works"] >= m]
    return out, f"/{lang}/research/"


S = {"type": "string"}
I = {"type": "integer"}
TOOLS = {
    "search_papers": (t_papers, "The lab's papers (journal and working papers): title, year, status, journal, authors, research area, summary, finding. Every argument is an optional filter; leave out what the question does not name.",
                      {"year": I, "year_from": {"type": "integer", "description": "this year or later"}, "year_to": {"type": "integer", "description": "this year or earlier"}, "kind": {"type": "string", "enum": ["journal", "working"]}, "venue": S, "author": {"type": "string", "description": "co-author name in English, e.g. Mi-Hsiu Chiang"}, "area": S, "keyword": S}),
    "search_theses": (t_theses, "Master's theses written in the lab: author, title, academic year, the calendar year it was finished, area, summary.",
                      {"year": {"type": "integer", "description": "calendar year finished (e.g. 2025) or ROC academic year (e.g. 113)"}, "member": S, "area": {"type": "string", "description": "research area, e.g. AI and Machine Learning"}, "keyword": S}),
    "search_members": (t_members, "Lab members: name, cohort, enrolled or graduated, founder, headline (current job), education, experience (internships, jobs), awards.",
                       {"cohort": I, "status": {"type": "string", "enum": ["enrolled", "graduated"]}, "name": S, "keyword": S}),
    "search_history": (t_history, "The lab's timeline: milestones, papers, grants, theses and awards by date, with the people involved.",
                       {"year": I, "kind": {"type": "string", "enum": ["milestone", "paper", "grant", "thesis", "award"]}, "person": S, "keyword": S}),
    "search_grants": (t_grants, "NSTC research grants: title, kind, period (start–end), principal investigator.",
                      {"year": {"type": "integer", "description": "a year the grant was running"}, "start_from": {"type": "integer", "description": "started this year or later"},
                       "start_to": {"type": "integer", "description": "started this year or earlier"}, "keyword": S}),
    "venue_counts": (t_venues, "How many journal papers the lab has in each journal, most first. Use for which journals, how many per journal, or journals published in more than once.",
                     {"min_papers": {"type": "integer", "description": "keep journals with at least this many papers (more than once = 2)"}}),
    "area_counts": (t_areas, "How many works (papers plus master's theses) each research area has, with the titles. Use for any question about how many works an area has or which areas have more than N.",
                    {"min_works": {"type": "integer", "description": "keep areas with at least this many works"}}),
    "search_courses": (t_courses, "Courses Prof. Hsin-Yu Chiu teaches: code, level (ug = undergraduate, grad), name, note (who takes it, required or elective).",
                       {"keyword": S}),
}
TOOL_SPEC = [{"type": "function", "function": {"name": n, "description": d, "parameters": {"type": "object", "properties": p}}} for n, (_, d, p) in TOOLS.items()]
TOOL_HINT = {
    "zh-tw": "\n\n網站資料最前面幾則是從網站資料庫查出來的清單（論文、碩士論文、成員、沿革、課程），每行一筆。問題要清單或數量時，照這些清單回答：符合問題條件的全部列出，不要漏也不要多，數量一律照該清單開頭寫的「共 N 筆」，不要自己數；各領域篇數照那一列的 count_as_said 講出組成（包含哪幾種、各幾篇），不要只說總數；清單裡沒有符合的就說網站上沒有。",
    "en": "\n\nThe first passages are lists queried from the site's database (papers, theses, members, history, courses), one row per line. When the question asks for a list or a count, answer from these rows: list every row that fits the question, none left out and none added, and give the count exactly as the list's first line states it (N rows), never your own count; for works per area, say what the count is made of as that row's count_as_said gives it, not the total alone; if no row fits, say the site lists none.",
}


PLAN = ("You choose database queries for questions about IFA Lab (a university research lab). Call the tools whose rows "
        "would answer the question; use only filters the question states (a year, a journal, a person's name exactly as written, "
        "a cohort, a topic keyword). Papers of any kind (journal or working paper, 工作論文, 期刊論文), by year or otherwise, "
        "come from search_papers with kind set when the question names it, but how many works or papers a research area has comes from area_counts (the same count the site shows); search_history is only for milestones, awards and "
        "what happened in a year in general. Grants come from search_grants, theses from search_theses. "
        "If no tool fits (e.g. opinions, how to apply, contact details, what a page says), reply NONE.")
TITLES = {"zh-tw": {"search_papers": "論文清單", "search_theses": "碩士論文", "search_members": "成員資料", "search_history": "沿革", "search_courses": "老師開的課", "search_grants": "國科會計畫", "area_counts": "各領域篇數", "venue_counts": "各期刊篇數"},
          "en": {"search_papers": "Papers", "search_theses": "Master's theses", "search_members": "Members", "search_history": "History", "search_courses": "Courses", "search_grants": "Grants", "area_counts": "Works per area", "venue_counts": "Papers per journal"}}


def chat(base, body):
    req = urllib.request.Request(f"{base}/v1/chat/completions", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)["choices"][0]["message"]


def lookups(name, base, q, lang):
    """Stage 1: a short planner prompt picks the queries. Given the long answering prompt with tools, the model never
    called them, and a forced call made it write fake calls and repeat itself."""
    f = facts()
    if not f:
        return []
    try:
        m = chat(base, {"model": name, "max_tokens": 300, "temperature": 0, "tools": TOOL_SPEC,
                        "messages": [{"role": "system", "content": PLAN}, {"role": "user", "content": q}]})
    except Exception as e:
        print(f"plan error: {e}", flush=True)
        return []
    out = []
    for c in (m.get("tool_calls") or [])[:3]:
        fn = c.get("function", {})
        tool = TOOLS.get(fn.get("name"))
        try:
            args = json.loads(fn.get("arguments") or "{}")
        except Exception:
            args = {}
        if not tool or not isinstance(args, dict):
            continue
        rows, url = tool[0](f, args, lang)
        print(f"tool {fn.get('name')} -> {len(rows)}", flush=True)  # no arguments in logs: they carry the question
        # say which filters made the list, so the model does not re-check "2025 or later" against rows from 2026 and drop them
        cond = [f"{k}={v}" for k, v in args.items() if k != "keyword" and v not in (None, "", 0)]
        if lang == "zh-tw":
            head = f"共 {len(rows)} 筆" + (f"，每一筆都已符合條件（{', '.join(cond)}）" if cond and rows else "") + "\n"
        else:
            head = f"{len(rows)} rows" + (f", every row already meets the conditions ({', '.join(cond)})" if cond and rows else "") + "\n"
        out.append({"title": TITLES[lang][fn["name"]], "section": "", "url": url,
                    "text": head + "\n".join(json.dumps(r, ensure_ascii=False) for r in rows[:25])[:3500]})
    return out


def answer(q, lang, hits):
    m = running_model()
    if not m:
        warm()
        return {"answer": "", "mode": "warming"}
    name, base = m
    extra = lookups(name, base, q, lang)
    # the query rows come first and the page passages are cut to four: behind six passages the model kept answering
    # from the page text and dropped rows (a required course, an intern)
    kept = hits[:4] if extra else hits
    allp = extra + kept
    ctx = "\n\n".join(f"[{i + 1}] {p['title']} › {p['section']}\n{p['text']}" for i, p in enumerate(allp)) or "（沒有找到相關資料）"
    body = {
        "model": name,
        "messages": [
            {"role": "system", "content": SYS[lang] + (TOOL_HINT[lang] if extra else "") + ("\n\n網站資料：\n" if lang == "zh-tw" else "\n\nSite passages:\n") + ctx},
            {"role": "user", "content": q},
        ],
        "max_tokens": 900 if name.startswith("gpt-oss") else 700,
        "temperature": 0.3,
    }
    try:
        text = (chat(base, body).get("content") or "").strip()
        text = re.sub(r"<think>[\s\S]*?</think>", "", text).strip()
    except Exception as e:
        print(f"llm error: {e}", flush=True)
        return {"answer": "", "mode": "error"}
    return {"answer": text, "mode": "llm" if text else "error", "model": name, "kept": len(kept),
            "extra": [{"title": p["title"], "url": p["url"], "text": p["text"][:220]} for p in extra]}

class H(BaseHTTPRequestHandler):
    def send(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == "/health":
            m = running_model()
            return self.send(200, {"ok": True, "model": m[0] if m else None, "facts": bool(facts())})
        self.send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/ask":
            return self.send(404, {"error": "not found"})
        try:
            n = min(int(self.headers.get("Content-Length", "0")), 32768)
            data = json.loads(self.rfile.read(n) or b"{}")
            q = str(data.get("q", "")).strip()[:MAX_Q]
            lang = "en" if data.get("lang") == "en" else "zh-tw"
            hits = [{k: str(p.get(k, ""))[:1400] for k in ("title", "section", "text")}
                    for p in (data.get("passages") or [])[:6] if isinstance(p, dict)]
        except Exception:
            return self.send(400, {"error": "bad request"})
        if len(q) < 2:
            return self.send(400, {"error": "empty question"})
        t = time.time()
        res = answer(q, lang, hits)
        print(f"ask {lang} {res['mode']} {time.time() - t:.1f}s len={len(q)}", flush=True)  # no question text in logs
        self.send(200, res)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
