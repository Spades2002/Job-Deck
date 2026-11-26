import { cleanJobDescription, sponsorshipNeededFor } from './analysis';
import type { JobAnalysis, JobRecord, ProfileData } from './types';

// ============================================================================
// JOB INSIGHTS (deterministic, no AI)
//
// Turns an advert into: a one-line summary, highlight tags, what the company
// offers, what it wants, and what is missing from my CV or unclear in the advert.
// ============================================================================

export interface JobInsights {
  summary: string;
  highlights: string[];
  offers: string[];
  wants: string[];
  missingOrUnclear: string[];
}

const HEADING_ONLY = /^(?:what we(?:'re| are)? (?:offer|looking for)|what you(?:'ll| will) (?:get|need|do|bring)|why (?:join|work)[a-z ]*|your profile|the role|who you are|key responsibilities|about (?:the )?(?:role|company|us)|requirements?|benefits?|responsibilities|the (?:ideal )?candidate|skills? (?:and|&) experience)\s*:?$/i;

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\r?\n+|•|•|\s-\s(?=[A-Z])/)
    .map((s) => s.replace(/^[\s•\-–*]+/, '').trim())
    .filter((s) => s.length > 8 && s.split(/\s+/).length >= 3 && !HEADING_ONLY.test(s.trim()));
}

function shorten(sentence: string, max = 95): string {
  let s = sentence
    .replace(/^(?:you will|you'll|the successful candidate will|the successful candidate|we are looking for|we're looking for|we are seeking|we offer|we provide|you should|you must|you need to|you need|candidates (?:must|should|will)|applicants (?:must|should))\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = s.search(/[.;:]\s/);
  if (cut > 25) s = s.slice(0, cut);
  if (s.length > max) {
    const slice = s.slice(0, max);
    const lastSpace = slice.lastIndexOf(' ');
    s = `${slice.slice(0, lastSpace > 40 ? lastSpace : max).replace(/[,\s]+$/, '')}…`;
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item).toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

const BOILERPLATE_START = /^(about (?:us|the company|the role)|who we are|our (?:company|mission|values)|equal opportunit|we are an equal|apply (?:now|today|here)|click|closing date|job (?:reference|ref|id))/i;

const OFFER_CUES =
  /\b(we offer|we provide|you(?:'ll| will) (?:receive|get|benefit|gain|join|have access)|benefits?|salary|bonus|pension|holiday|annual leave|days? (?:of )?(?:annual )?leave|training|development|mentor(?:ing|ship)?|graduate (?:programme|program|scheme|training)|career progression|progression|flexible|hybrid|remote|private (?:medical|healthcare)|health (?:insurance|cover|care)|share (?:scheme|options)|equity|relocation|visa sponsorship|sponsorship (?:is )?(?:available|offered)|office (?:in|located)|located in|central london|free lunch|gym|wellbeing|paid (?:time off|study)|professional (?:membership|registration|chartership)|chartered|learning budget)\b/i;

const WANT_CUES =
  /\b(must|required|requires?|requirements?|essential|you (?:will )?(?:have|hold|possess|need|are)|experience (?:of|in|with)|knowledge of|proficien(?:t|cy)|familiar(?:ity)? with|understanding of|ability to|degree|bsc|msc|beng|meng|2:1|2:2|first[- ]class|upper second|pursuing|studying|strong|solid|working knowledge|hands[- ]on|competen(?:t|ce))\b/i;

function detectDegree(text: string): string | null {
  const m = text.match(/[^.;\n]{0,60}\b(?:degree|bsc|beng|msc|meng)\b[^.;\n]{0,60}/i);
  if (!m) return null;
  const chunk = m[0];
  const cls = chunk.match(/\b(upper second|lower second|2:1|2:2|first[- ]class|1st)\b/i);
  const subj = chunk.match(/\b(?:in|or)\s+(?:an?\s+)?([A-Za-z&/ ]{3,38}?)(?=\s+(?:subject|discipline|field|or|and|with|from)\b|[.,;)]|$)/i);
  const stem = /\bSTEM\b/i.test(chunk);
  const parts = [
    cls ? cls[1].charAt(0).toUpperCase() + cls[1].slice(1).toLowerCase() : '',
    stem ? 'STEM' : '',
    'degree',
  ].filter(Boolean);
  let label = parts.join(' ');
  if (!stem && subj) label += ` in ${subj[1].trim().toLowerCase()}`;
  return label;
}

function detectEmploymentType(text: string): string | null {
  if (/\b(full[- ]time)\b/i.test(text)) return 'Full-time role';
  if (/\b(part[- ]time)\b/i.test(text)) return 'Part-time role';
  if (/\b(internship|placement|year in industry)\b/i.test(text)) return 'Internship / placement';
  if (/\bgraduate\s+(?:scheme|programme|program)\b/i.test(text)) return 'Graduate scheme';
  if (/\b(permanent)\b/i.test(text)) return 'Permanent role';
  if (/\b(fixed[- ]term|contract)\b/i.test(text)) return 'Contract role';
  return null;
}

function detectArrangement(text: string): string | null {
  if (/\bhybrid\b/i.test(text)) return 'Hybrid';
  if (/\b(fully remote|remote[- ]first|100% remote|work from home|remote working|remote)\b/i.test(text)) return 'Remote';
  if (/\b(on[- ]?site|in[- ]office|office[- ]based|site[- ]based)\b/i.test(text)) return 'On-site';
  return null;
}

function titleCaseTerm(term: string): string {
  if (/^[a-z]{1,4}$/.test(term) && !['ros', 'plc', 'pid', 'sql', 'api', 'cad', 'fea', 'cfd'].includes(term)) {
    return term.toUpperCase();
  }
  if (/^(ros2?|plc|plcs|pid|sql|api|apis|cad|fea|cfd|scada|hmi|fpga|rtos|uart|spi|i2c|pcb|oop|aws|sil|dcs|vfd|nlp|daq|ai|c\+\+|c#)$/i.test(term)) {
    return term.toUpperCase().replace('PLCS', 'PLCs').replace('APIS', 'APIs');
  }
  return term.charAt(0).toUpperCase() + term.slice(1);
}

export function buildJobInsights(job: JobRecord, analysis: JobAnalysis, profile: ProfileData): JobInsights {
  const cleaned = cleanJobDescription(job.description);
  const sentences = splitSentences(cleaned);
  const flat = cleaned.replace(/\s+/g, ' ');

  // ---- Summary: the first sentence that describes the work
  const describing =
    sentences.find(
      (s) =>
        s.length >= 50 &&
        !BOILERPLATE_START.test(s) &&
        /\b(develop|design|build|deliver|work(?:ing)? on|responsible|support|lead|join|manage|create|maintain|test|programme|program|engineer|analy[sz]e|implement|you will|opportunity)\b/i.test(s)
    ) || sentences.find((s) => s.length >= 40 && !BOILERPLATE_START.test(s)) || sentences[0] || '';
  const summary = describing.length > 260 ? `${describing.slice(0, 257).replace(/\s+\S*$/, '')}…` : describing;

  // ---- Wants
  const reqTerms = analysis.atsTerms.filter((t) => t.required && t.category !== 'Verbs & soft skills');
  const wantSentences = sentences
    .filter((s) => s !== describing && WANT_CUES.test(s) && !OFFER_CUES.test(s) && !BOILERPLATE_START.test(s) && s.length <= 260)
    .map((s) => shorten(s));
  const wants = uniqueBy(wantSentences, (s) => s.slice(0, 40)).slice(0, 6);
  if (wants.length < 3) {
    for (const t of reqTerms.slice(0, 5)) {
      const label = titleCaseTerm(t.term);
      if (!wants.some((w) => w.toLowerCase().includes(t.normalized))) wants.push(label);
      if (wants.length >= 5) break;
    }
  }

  // ---- Offers
  const offerSentences = sentences
    .filter((s) => OFFER_CUES.test(s) && !/\b(must|required|essential)\b/i.test(s) && s.length <= 260)
    .map((s) => shorten(s));
  const offers = uniqueBy(offerSentences, (s) => s.slice(0, 40)).slice(0, 5);
  const arrangement = detectArrangement(flat);
  if (job.location && !offers.some((o) => o.toLowerCase().includes(job.location.split(',')[0].toLowerCase()))) {
    offers.push(`${job.location.split(',')[0].trim()} location`);
  }
  if (job.salaryRaw && !offers.some((o) => /£|₹|salary/i.test(o))) offers.unshift(`Salary: ${job.salaryRaw}`);
  if (arrangement && !offers.some((o) => new RegExp(arrangement, 'i').test(o))) offers.push(`${arrangement} working`);

  // ---- Highlights (tags)
  const highlights: string[] = [];
  const degree = detectDegree(flat);
  if (degree) highlights.push(degree);
  const techTerms = analysis.atsTerms
    .filter((t) => t.category === 'Tools & technical skills')
    .sort((a, b) => b.importanceScore - a.importanceScore)
    .slice(0, 6);
  for (const t of techTerms) highlights.push(titleCaseTerm(t.term));
  if (job.location) highlights.push(`${job.location.split(',')[0].trim()} based`);
  const employment = detectEmploymentType(`${job.title} ${flat}`);
  if (employment) highlights.push(employment);
  if (arrangement) highlights.push(arrangement);
  const finalHighlights = uniqueBy(highlights, (h) => h).slice(0, 12);

  // ---- Missing or unclear
  const missing: string[] = [];
  const missingSkills = analysis.atsTerms
    .filter((t) => t.matchStatus === 'Missing' && t.category !== 'Verbs & soft skills')
    .sort((a, b) => b.importanceScore - a.importanceScore)
    .slice(0, 6);
  for (const t of missingSkills) missing.push(`${titleCaseTerm(t.term)} (not in your CV)`);

  const yearsMatch = flat.match(/\b(\d+)\s*\+?\s*(?:to\s+\d+\s*)?years?(?:'?\s+of)?\s+(?:relevant\s+|industry\s+|commercial\s+|professional\s+)?experience/i);
  if (yearsMatch && Number(yearsMatch[1]) >= 2) missing.push(`Asks for ${yearsMatch[1]}+ years of experience`);

  const hasSalary = Boolean(job.salaryRaw) || /[£₹]\s?\d|\bsalary\b.*\d/i.test(flat);
  if (!hasSalary) missing.push('Salary range');
  const needsSponsorship = sponsorshipNeededFor(profile.nationality, job.market);
  if (needsSponsorship && analysis.wordingScan.status === 'Not mentioned') missing.push('Visa sponsorship details');
  if (needsSponsorship && analysis.wordingScan.status === 'Does not sponsor') missing.push('Advert says it does not sponsor visas');
  if (!offers.some((o) => /benefit|pension|holiday|leave|insurance|bonus|healthcare|medical/i.test(o)) && !/\bbenefits?\b/i.test(flat)) {
    missing.push('Benefits package');
  }
  if (!arrangement) missing.push('Remote/hybrid flexibility');
  if (!job.closingDate && !/closing date|apply by|deadline/i.test(flat)) missing.push('Closing date');
  if (flat.length < 400) missing.push('Only a short extract of the advert is available; open the original posting for the full text');

  return {
    summary,
    highlights: finalHighlights,
    offers: offers.slice(0, 6),
    wants: wants.slice(0, 7),
    missingOrUnclear: uniqueBy(missing, (m) => m).slice(0, 9),
  };
}
