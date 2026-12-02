import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { lab, advisor, areas, studentProjects } from '@/data/lab';
import { labEvents } from '@/lib/history';

/** K喵's structured data: the same collections the pages are built from, for the Spark service's query tools
    (papers, theses, members, history, courses). Questions with a filter (a year, a journal, a person, a topic) are
    answered from these rows instead of from page passages, where a list cut across two passages lost entries. */
export const GET: APIRoute = async () => {
  const members = (await getCollection('members')).sort((a, b) => a.data.cohort - b.data.cohort || a.data.order - b.data.order);
  const name = (id: string) => members.find((m) => m.id === id)?.data.name ?? { zh: id, en: id };
  const areaName = (k?: string) => areas.find((a) => a.key === k)?.name;
  const pubs = (await getCollection('publications')).map((p) => ({ ...p.data, id: p.id })).sort((a, b) => b.year - a.year);
  const theses = (await getCollection('theses')).map((x) => x.data);
  const grants = (await getCollection('grants')).map((g) => g.data);
  const events = (await labEvents('zh-tw')).map((e) => ({ date: e.date, kind: e.kind, text: e.text, who: (e.who ?? []).map(name) }));
  const facts = {
    lab: { name: lab.name, dept: lab.dept },
    areas: areas.map((a) => ({ key: a.key, name: a.name })),
    papers: pubs.map((p) => ({
      id: p.id, kind: p.kind, year: p.year, status: p.status, title: p.title, venue: p.venue ?? null, authors: p.authors,
      area: areaName(p.area), tags: p.tags, plain: p.plain, finding: p.points?.finding ?? null,
    })),
    theses: theses.map((x) => ({ member: x.member, name: name(x.member), academicYear: x.academicYear, finished: x.academicYear + 1912, area: areaName(x.area), title: x.title, plain: x.plain ?? null })),
    members: members.map((m) => ({
      id: m.id, name: m.data.name, cohort: m.data.cohort, status: m.data.status, now: m.data.now ?? null, degree: m.data.degree, founder: !!m.data.founder,
      headline: m.data.headline, education: m.data.education, experience: m.data.experience, awards: m.data.awards,
      research: m.data.research, projects: m.data.projects, filled: !!m.data.bio, bio: m.data.bio ?? null,
    })),
    grants,
    events,
    courses: advisor.courses,
    projects: studentProjects.map((p) => ({ name: p.name, year: p.year, award: p.award ?? null, desc: p.desc, members: p.members.map(name) })),
  };
  return new Response(JSON.stringify(facts), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
