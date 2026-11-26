import { ensureDb, isDbConfigured, mapJobRow, mapProfileRow, PROFILE_PUBLIC_COLUMNS } from './db';
import { getDemoBootstrap, setDemoJobAi } from './demoStore';
import { ollamaChat, type ChatMessage } from './llm';
import type { AiJobAnalysis, JobRecord, LlmSettings, ProfileData } from '../shared/types';

const demoStore = new Map<number, AiJobAnalysis>();

export async function getAllAnalyses(): Promise<Record<number, AiJobAnalysis>> {
  if (!isDbConfigured()) return Object.fromEntries(demoStore.entries());
  const p = await ensureDb();
  const res = await p.query('SELECT job_id, analysis FROM job_ai_analysis');
  const out: Record<number, AiJobAnalysis> = {};
  for (const row of res.rows) out[Number(row.job_id)] = row.analysis as AiJobAnalysis;
  return out;
}

export async function saveAnalysis(jobId: number, analysis: AiJobAnalysis): Promise<void> {
  if (!isDbConfigured()) {
    demoStore.set(jobId, analysis);
    return;
  }
  const p = await ensureDb();
  await p.query(
    `INSERT INTO job_ai_analysis (job_id, model, analysis, created_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (job_id) DO UPDATE SET model = EXCLUDED.model, analysis = EXCLUDED.analysis, created_at = NOW()`,
    [jobId, analysis.model, JSON.stringify(analysis)]
  );
}

export async function setJobAiFit(jobId: number, fit: number | null, reason: string): Promise<void> {
  if (!isDbConfigured()) {
    setDemoJobAi(jobId, fit, reason);
    return;
  }
  const p = await ensureDb();
  await p.query('UPDATE jobs SET ai_fit = $1, ai_fit_reason = $2 WHERE id = $3', [fit, reason.slice(0, 300), jobId]);
}

export async function loadProfileAndJobs(ids: number[]): Promise<{ profile: ProfileData; jobs: JobRecord[] }> {
  if (!isDbConfigured()) {
    const b = getDemoBootstrap();
    const set = new Set(ids);
    return { profile: b.profile, jobs: b.jobs.filter((j) => set.has(j.id)) };
  }
  const p = await ensureDb();
  const [profileRes, jobsRes] = await Promise.all([
    p.query(`SELECT ${PROFILE_PUBLIC_COLUMNS} FROM profile WHERE id = 1`),
    p.query('SELECT * FROM jobs WHERE id = ANY($1::int[])', [ids]),
  ]);
  return { profile: mapProfileRow(profileRes.rows[0]), jobs: jobsRes.rows.map(mapJobRow) };
}

/** Short scoring prompt: only a number and one sentence, so each job takes a few seconds. */
export function buildScoreMessages(job: JobRecord, profile: ProfileData): ChatMessage[] {
  const description = String(job.description || '').replace(/\s+/g, ' ').trim().slice(0, 3000);
  return [
    {
      role: 'system',
      content:
        'You rate how well a job advert suits a graduate candidate. Answer in strict JSON only. ' +
        'Use only facts in the advert. A role in the wrong field, or needing much more experience than the candidate has, scores below 30.',
    },
    {
      role: 'user',
      content:
        `Candidate:\n${profileDigest(profile)}\n\nJob title: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location}\n\nAdvert:\n${description}\n\n` +
        'Return JSON with exactly: "fit" (whole number 0 to 100) and "fit_reason" (one sentence under 20 words).',
    },
  ];
}

export async function scoreJobFit(job: JobRecord, profile: ProfileData, llm: LlmSettings): Promise<{ fit: number; reason: string }> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await ollamaChat(llm, buildScoreMessages(job, profile), { json: true, temperature: 0.1, maxTokens: 120 });
      const a = parseAnalysis(raw, llm.model);
      if (a.fit == null) throw new Error('No score returned');
      await setJobAiFit(job.id, a.fit, a.fitReason);
      return { fit: a.fit, reason: a.fitReason };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('AI scoring failed');
}

function profileDigest(profile: ProfileData): string {
  const skills = (profile.skills || [])
    .map((s) => s.name)
    .filter(Boolean)
    .slice(0, 30)
    .join(', ');
  const titles = (profile.jobTitles || []).slice(0, 6).join(', ');
  return [
    `Nationality: ${profile.nationality || 'not stated'}`,
    `Education: ${profile.educationLevel || 'not stated'}`,
    titles ? `Target roles: ${titles}` : '',
    skills ? `Skills: ${skills}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildMessages(job: JobRecord, profile: ProfileData): ChatMessage[] {
  const description = String(job.description || '').replace(/\s+/g, ' ').trim().slice(0, 5000);
  const system =
    'You read job adverts for a graduate engineer and answer in strict JSON. ' +
    'Use only facts written in the advert. Never invent salary, benefits, visa policy or requirements. ' +
    'If something is not stated, leave it out of the lists. Keep every item short, under 14 words, in UK English.';
  const user =
    `Candidate:\n${profileDigest(profile)}\n\n` +
    `Job title: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location}\n\nAdvert:\n${description}\n\n` +
    'Return JSON with exactly these keys:\n' +
    '"summary": one sentence of at most 25 words saying what the role is and who it suits;\n' +
    '"highlights": up to 6 short tags such as salary, work pattern, degree level, sponsorship, tools;\n' +
    '"offers": up to 5 things the company offers or provides;\n' +
    '"wants": up to 6 things the company asks for;\n' +
    '"missing": up to 5 things the candidate appears to lack or that the advert leaves unclear;\n' +
    '"fit": a whole number 0 to 100 for how well the candidate matches;\n' +
    '"fit_reason": one short sentence explaining the number.';
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

function strList(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of v) {
    const t = String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export function parseAnalysis(raw: string, model: string): AiJobAnalysis {
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model did not return JSON');
  const obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  const fitNum = Number(obj.fit);
  return {
    summary: String(obj.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, 240),
    highlights: strList(obj.highlights, 6),
    offers: strList(obj.offers, 5),
    wants: strList(obj.wants, 6),
    missingOrUnclear: strList(obj.missing ?? obj.missingOrUnclear, 5),
    fit: Number.isFinite(fitNum) ? Math.max(0, Math.min(100, Math.round(fitNum))) : null,
    fitReason: String(obj.fit_reason ?? obj.fitReason ?? '').replace(/\s+/g, ' ').trim().slice(0, 240),
    model,
    createdAt: new Date().toISOString(),
  };
}

// One job at a time: a small local model on a laptop should not be asked to do several in parallel.
let chain: Promise<unknown> = Promise.resolve();

export function analyseJob(job: JobRecord, profile: ProfileData, llm: LlmSettings): Promise<AiJobAnalysis> {
  const run = async (): Promise<AiJobAnalysis> => {
    const messages = buildMessages(job, profile);
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await ollamaChat(llm, messages, { json: true, temperature: 0.1, maxTokens: 700 });
        const analysis = parseAnalysis(raw, llm.model);
        await saveAnalysis(job.id, analysis);
        if (analysis.fit != null) await setJobAiFit(job.id, analysis.fit, analysis.fitReason);
        return analysis;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('AI analysis failed');
  };
  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}
