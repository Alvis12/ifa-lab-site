import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { lab, advisor, areas, studentProjects } from '@/data/lab';

/** llms-full.txt: everything llms.txt points to, written out in both languages, so an assistant that reads one file
    can say what the lab is and who does what without guessing from older pages elsewhere. */
export const GET: APIRoute = async ({ site }) => {
  const u = (p: string) => new URL(p, site).href;
  const members = (await getCollection('members')).filter((m) => !m.data.placeholder)
    .sort((a, b) => a.data.cohort - b.data.cohort || a.data.order - b.data.order);
  const pubs = (await getCollection('publications')).sort((a, b) => b.data.year - a.data.year);
  const theses = await getCollection('theses');
  const grants = await getCollection('grants');
  const area = (k: string) => areas.find((a) => a.key === k)?.name;
  const L: string[] = [
    `# ${lab.short}：${lab.name.zh}（${lab.name.en}）`,
    '',
    `${lab.short}（${lab.name.zh}）是${lab.dept.zh}的金融科技與 AI 實驗室，${lab.founded.slice(0, 4)} 年 8 月成立，由${advisor.name.zh}${advisor.title.zh}主持。官方網站：${u('/zh-tw/')}（英文 ${u('/en/')}）。`,
    '',
    ...lab.mission.flatMap((m) => [m.zh, m.en, '']),
    '## 基本資料 Facts',
    `- 系所 Department: ${lab.dept.zh} / ${lab.dept.en}`,
    `- 主持人 Advisor: ${advisor.name.zh}（${advisor.name.en}），${advisor.title.zh} / ${advisor.title.en}`,
    `- 成立 Founded: ${lab.founded}`,
    `- 實驗室 Lab room: ${lab.contact.lab.zh} / ${lab.contact.lab.en}`,
    `- 地址 Address: ${lab.contact.address.zh} / ${lab.contact.address.en}`,
    `- 聯絡 Contact: ${lab.contact.email}; ${lab.contact.phone}`,
    `- 招生 Admissions: 資管系碩士班，題目不限金融；詳見 ${u('/zh-tw/join/')} / master's students, see ${u('/en/join/')}`,
    '',
    '## 研究領域 Research areas',
    ...areas.map((a) => `- ${a.name.zh}（${a.name.en}）：${a.blurb.zh} / ${a.blurb.en}`),
    '',
    '## 開設課程 Courses taught by the advisor',
    ...advisor.courses.map((c) => `- ${c.code} ${c.name.zh}（${c.name.en}）：${c.note.zh}`),
    '',
    '## 成員 Members',
  ];
  for (const m of members) {
    const d = m.data;
    const th = theses.find((x) => x.data.member === m.id);
    L.push('', `### ${d.name.zh}${d.name.en ? `（${d.name.en}）` : ''}`, `- 頁面 Page: ${u(`/zh-tw/members/${m.id}/`)}`,
      `- 第 ${d.cohort} 屆，${d.status === 'graduated' ? '已畢業 alumni' : '在學 enrolled'}${d.founder ? '，創始成員 founding member' : ''}`);
    if (d.headline) L.push(`- ${d.headline.zh} / ${d.headline.en}`);
    if (d.now) L.push(`- 畢業後 Now: ${d.now.zh} / ${d.now.en}`);
    if (d.research.length) L.push(`- 研究興趣 Interests: ${d.research.join(', ')}`);
    if (th) L.push(`- 碩士論文 Thesis（${th.data.academicYear} 學年度）: ${th.data.title.zh} / ${th.data.title.en}`);
    if (d.bio) L.push(`- 簡介 Bio: ${d.bio.zh}`);
  }
  L.push('', '## 碩士論文 Master\'s theses');
  for (const t of theses) {
    const who = members.find((m) => m.id === t.data.member)?.data.name;
    L.push(`- ${who?.zh ?? t.data.member}，${t.data.academicYear} 學年度，${area(t.data.area)?.zh ?? ''}：〈${t.data.title.zh}〉 "${t.data.title.en}"${t.data.plain ? `。${t.data.plain.zh}` : ''}`);
  }
  L.push('', '## 論文 Publications');
  for (const p of pubs) {
    const d = p.data;
    L.push(`- ${d.authors.join(', ')} (${d.year || 'forthcoming'}). ${d.title}. ${d.venue ?? 'Working paper'}.${d.doi ? ` https://doi.org/${d.doi}` : ''} [${area(d.area)?.zh ?? ''}] ${u(`/zh-tw/papers/${p.id}/`)}`);
    if (d.plain) L.push(`  - 白話 In short: ${d.plain.zh} / ${d.plain.en}`);
    if (d.points) L.push(`  - 發現 Finding: ${d.points.finding.zh}`);
  }
  L.push('', '## 研究計畫 Grants');
  for (const g of grants) L.push(`- ${g.data.title.zh}（${g.data.title.en}），${g.data.period}，${g.data.kind.zh}，主持人 PI: ${g.data.pi}`);
  L.push('', '## 學生專案 Student projects');
  for (const p of studentProjects) L.push(`- ${p.name}（${p.year}）：${p.desc.zh}${p.award ? `；${p.award.zh}` : ''}`);
  L.push('');
  return new Response(L.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
