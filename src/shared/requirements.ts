import { scanVisaWording } from './analysis';

/** A job-like object: only the fields the requirement checks need. */
export interface RequirementJob {
  title: string;
  description: string;
  market?: 'UK' | 'India';
  country?: 'UK' | 'India';
}

export interface Requirements {
  /** Only keep UK jobs that sponsor visas (advert wording or licensed sponsor). */
  sponsorship: boolean;
  /** Maximum years of experience the advert may ask for (null means no limit). */
  maxYears: number | null;
  /** Reject senior, lead and similar titles. */
  excludeSenior: boolean;
}

export const NO_REQUIREMENTS: Requirements = { sponsorship: false, maxYears: null, excludeSenior: false };

const WORD_NUMBERS: Record<string, number> = { zero: 0, no: 0, one: 1, two: 2, three: 3, four: 4, five: 5 };

/**
 * Reads the "what should JobDeck prioritise" text and pulls out the hard requirements.
 * Everything else in the text stays a soft keyword bonus. No AI: plain pattern matching.
 */
export function parseRequirements(text: string): Requirements {
  const t = String(text || '').toLowerCase();
  const req: Requirements = { sponsorship: false, maxYears: null, excludeSenior: false };
  if (!t.trim()) return req;

  if (/\b(visa|sponsor(?:ship|ed|s|ing)?|skilled worker|tier\s*2)\b/.test(t) && !/\b(no|without|not)\s+(?:visa\s+)?sponsor/.test(t)) {
    req.sponsorship = true;
  }

  const setYears = (n: number) => {
    req.maxYears = req.maxYears === null ? n : Math.min(req.maxYears, n);
  };

  if (/\b(fresher|freshers|fresh graduate|no (?:prior |previous |relevant |work |industry )*experience|zero (?:work |industry )?experience|without (?:any )?experience|0 (?:years?|yrs?)|(?:requires?|needs?|with)\s+0\b|0 work experience|0 experience)\b/.test(t)) {
    setYears(0);
  }
  const range = t.match(/\b(\d)\s*(?:-|–|to)\s*(\d)\s*(?:years?|yrs?)\b/);
  if (range) setYears(Number(range[2]));
  const upTo = t.match(/\b(?:up to|max(?:imum)?|at most|no more than|under|less than|below|within)\s+(\d|zero|one|two|three|four|five)\s*(?:\+\s*)?(?:years?|yrs?)\b/);
  if (upTo) setYears(WORD_NUMBERS[upTo[1]] ?? Number(upTo[1]));

  if (/\b(graduate|entry[\s-]?level|junior|early careers?|new grad|trainee|intern(?:ship)?|apprentice(?:ship)?)\b/.test(t)) {
    if (req.maxYears === null) setYears(1);
  }
  if (/\b(no senior|not senior|exclude senior|avoid senior|no lead|junior)\b/.test(t)) req.excludeSenior = true;
  if (req.maxYears !== null) req.excludeSenior = true;
  return req;
}

export function hasRequirements(r: Requirements): boolean {
  return r.sponsorship || r.maxYears !== null || r.excludeSenior;
}

const SENIOR_STRONG_RE =
  /\b(senior|sr\.?|principal|staff engineer|head of|director|vp|vice president|chief|architect|mid[\s-]?level|experienced|expert|engineer\s+(?:ii|iii|iv|2|3))\b/i;
const SENIOR_WEAK_RE = /\b(lead|manager|specialist)\b/i;
const ENTRY_TITLE_RE =
  /\b(grad(?:uate)?|early careers?|intern(?:ship)?|placement|junior|jr\.?|entry[\s-]?level|fresher|trainee|apprentice|new grad|graduate engineer trainee)\b/i;
const ENTRY_TEXT_RE =
  /\b(graduates?|early careers?|placement|fresher|freshers|trainee|entry[\s-]?level|junior|new\s+grad|no (?:prior |previous )?(?:work )?experience (?:required|needed|necessary)|0\s*(?:to|-|–)\s*[12]\s*years?)\b/i;

export function isSeniorTitle(title: string): boolean {
  if (SENIOR_STRONG_RE.test(title)) return true;
  // "Graduate Project Manager" style programmes stay entry level; plain "Lead" or "Manager" roles do not.
  return SENIOR_WEAK_RE.test(title) && !ENTRY_TITLE_RE.test(title);
}

/** Lowest number of years the advert asks for, taking the highest such demand across the text. */
export function requiredYears(description: string): number {
  const text = String(description || '');
  let max = 0;
  const re =
    /\b(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2})\s*)?(?:years?|yrs?)(?:['’]s?)?\s*(?:of\s+|')?\s*(?:(?:relevant|industry|commercial|professional|proven|hands[\s-]on|work(?:ing)?|practical|prior|previous|related|post[\s-]?graduate|solid|demonstrable)\s+)*(?:experience|exp\b|background|in\s+(?:a\s+)?(?:similar|related|the)\b)/gi;
  for (const m of text.matchAll(re)) {
    const low = parseInt(m[1], 10);
    if (Number.isFinite(low)) max = Math.max(max, low);
  }
  const alt = /\b(?:minimum|at least|min\.?|over|more than)\s+(?:of\s+)?(\d{1,2})\s*(?:\+\s*)?(?:years?|yrs?)\b/gi;
  for (const m of text.matchAll(alt)) max = Math.max(max, parseInt(m[1], 10));
  return max;
}

export type LevelClass = 'entry' | 'mid' | 'senior' | 'unknown';

/** Title first, then the years asked for, then wording: a senior title is never "entry level". */
export function classifyLevel(job: RequirementJob): LevelClass {
  if (isSeniorTitle(job.title)) return 'senior';
  const years = requiredYears(job.description);
  if (years >= 5) return 'senior';
  if (years >= 3) return 'mid';
  if (ENTRY_TITLE_RE.test(job.title)) return 'entry';
  if (years === 2) return 'mid';
  if (ENTRY_TEXT_RE.test(`${job.title}\n${job.description}`)) return 'entry';
  return 'unknown';
}

export interface RequirementResult {
  ok: boolean;
  reasons: string[];
}

/**
 * licensedSponsor is true when the UK Sponsor Register lists the employer. It is optional because the
 * register is only matched in the app, not while fetching; when it is undefined the sponsorship check
 * only rejects adverts that clearly refuse.
 */
export function checkRequirements(job: RequirementJob, req: Requirements, licensedSponsor?: boolean): RequirementResult {
  const reasons: string[] = [];
  if (!hasRequirements(req)) return { ok: true, reasons };

  if (req.excludeSenior && isSeniorTitle(job.title)) reasons.push('Senior or lead title');

  if (req.maxYears !== null) {
    const years = requiredYears(job.description);
    if (years > req.maxYears) reasons.push(`Asks for ${years}+ years of experience`);
    if (req.maxYears <= 1 && classifyLevel(job) === 'mid') reasons.push('Mid-level role');
    if (req.maxYears <= 1 && classifyLevel(job) === 'senior' && !reasons.includes('Senior or lead title')) reasons.push('Senior-level role');
  }

  const market = job.market || job.country;
  if (req.sponsorship && market === 'UK') {
    const wording = scanVisaWording(job.description).status;
    if (wording === 'Does not sponsor' || wording === 'Right to work required') {
      reasons.push('Advert does not offer sponsorship');
    } else if (licensedSponsor === false && wording !== 'Sponsors') {
      reasons.push('No sign of visa sponsorship');
    }
  }
  return { ok: reasons.length === 0, reasons };
}
