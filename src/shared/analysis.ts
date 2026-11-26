import type {
  AliasPair,
  AppSettings,
  AtsTermAnalysis,
  CvStructureIssue,
  EligibilityRuleResult,
  JobAnalysis,
  JobRecord,
  Market,
  ProfileData,
  RankedBullet,
  SalaryCheckResult,
  ScoreBreakdown,
  SkillCategory,
  SkillItem,
  SponsorMatchCandidate,
  SponsorMatchResult,
  WordingScanResult,
} from './types';
import {
  buildProfileSignature,
  computeRelevance,
  isGenericSkillTerm,
  isSpecificTechnicalTerm,
} from './relevance';

// ============================================================================
// 1. STOP WORDS & DOMAIN DICTIONARIES
// ============================================================================

export const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'also', 'am', 'an', 'and',
  'any', 'are', 'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below',
  'between', 'both', 'but', 'by', 'can', 'could', 'did', 'do', 'does', 'doing',
  'down', 'during', 'each', 'either', 'else', 'etc', 'even', 'every', 'few', 'for',
  'from', 'further', 'get', 'got', 'had', 'has', 'have', 'having', 'he', 'her',
  'here', 'hers', 'herself', 'him', 'himself', 'his', 'how', 'however', 'i', 'if',
  'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'like', 'make', 'many', 'may',
  'me', 'might', 'more', 'most', 'much', 'must', 'my', 'myself', 'need', 'no', 'nor',
  'not', 'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'ours',
  'ourselves', 'out', 'over', 'own', 'per', 'please', 'same', 'she', 'should', 'so',
  'some', 'such', 'take', 'than', 'that', 'the', 'their', 'theirs', 'them',
  'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to',
  'too', 'under', 'until', 'up', 'us', 'use', 'used', 'using', 'very', 'was', 'we',
  'well', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'within', 'without', 'work', 'working', 'would', 'you', 'your',
  'yours', 'yourself', 'yourselves',
  // Job-posting boilerplate words that are not meaningful skills/qualifications
  'role', 'position', 'job', 'candidate', 'candidates', 'applicant', 'applicants',
  'company', 'team', 'teams', 'opportunity', 'opportunities', 'responsibilities',
  'responsibility', 'description', 'apply', 'application', 'applications', 'join',
  'looking', 'seeking', 'successful', 'ideal', 'including', 'include', 'includes',
  'across', 'within', 'able', 'ability', 'day', 'days', 'week', 'month', 'year',
  'years', 'excellent', 'strong', 'good', 'great', 'high', 'highly', 'new', 'part',
  'full', 'time', 'based', 'ensure', 'provide', 'support', 'help', 'business',
  'services', 'solutions', 'environment', 'culture', 'benefits', 'salary', 'package',
  'equal', 'employer', 'diverse', 'diversity', 'inclusion', 'inclusive', 'click',
  'closing', 'date', 'location', 'title', 'department', 'reports', 'reporting',
]);

const TECH_TOOLS_HINTS = new Set([
  'python', 'java', 'javascript', 'typescript', 'c', 'c++', 'c#', 'go', 'golang',
  'rust', 'ruby', 'php', 'swift', 'kotlin', 'scala', 'r', 'sql', 'nosql', 'postgres',
  'postgresql', 'mysql', 'mongodb', 'redis', 'sqlite', 'oracle', 'graphql', 'rest',
  'restful', 'api', 'apis', 'react', 'reactjs', 'next', 'nextjs', 'vue', 'angular',
  'svelte', 'node', 'nodejs', 'express', 'fastapi', 'django', 'flask', 'spring',
  'springboot', 'dotnet', 'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'k8s',
  'terraform', 'ansible', 'jenkins', 'github', 'gitlab', 'git', 'linux', 'unix',
  'bash', 'shell', 'ci/cd', 'cicd', 'html', 'css', 'tailwind', 'tailwindcss',
  'sass', 'webpack', 'vite', 'pandas', 'numpy', 'scipy', 'scikit', 'sklearn',
  'tensorflow', 'pytorch', 'keras', 'spark', 'hadoop', 'kafka', 'airflow', 'dbt',
  'snowflake', 'tableau', 'powerbi', 'excel', 'matlab', 'simulink', 'cad', 'solidworks',
  'autocad', 'verilog', 'vhdl', 'fpga', 'embedded', 'rtos', 'mqtt', 'selenium',
  'playwright', 'cypress', 'jest', 'pytest', 'junit', 'jira', 'confluence', 'figma',
  'microservices', 'distributed', 'cloud', 'devops', 'mlops', 'machine', 'learning',
  'deep', 'nlp', 'computer', 'vision', 'algorithms', 'structures', 'oop', 'tdd',
  'agile', 'scrum', 'kanban', 'security', 'oauth', 'jwt', 'tls', 'http', 'tcp',
  'ros', 'ros2', 'gazebo', 'slam', 'opencv', 'lidar', 'imu', 'pid', 'control',
  'mechatronics', 'robotics', 'stm32', 'can', 'spi', 'i2c', 'uart', 'urdf',
  'moveit', 'eigen', 'cmake', 'arduino', 'raspberry', 'plc', 'labview', 'ansys',
]);

const QUALIFICATION_HINTS = new Set([
  'degree', 'bachelor', 'bachelors', 'bsc', 'beng', 'btech', 'be', 'ba', 'master',
  'masters', 'msc', 'meng', 'mtech', 'phd', 'doctorate', 'honours', 'honors',
  '2:1', '2:2', '1st', 'first', 'cgpa', 'gpa', 'percentage', 'graduate', 'fresher',
  'computer', 'science', 'engineering', 'mathematics', 'physics', 'stem',
  'certification', 'certified', 'diploma', 'accredited', 'chartered', 'ielts',
]);

const VERB_SOFT_HINTS = new Set([
  'communicate', 'communication', 'collaborate', 'collaboration', 'collaborative',
  'teamwork', 'leadership', 'lead', 'mentor', 'mentoring', 'problem', 'solving',
  'analytical', 'analysis', 'present', 'presentation', 'stakeholder', 'stakeholders',
  'ownership', 'initiative', 'adaptable', 'adaptability', 'creative', 'critical',
  'thinking', 'detail', 'oriented', 'organized', 'organisation', 'organization',
  'prioritise', 'prioritize', 'time', 'management', 'design', 'develop', 'build',
  'architect', 'implement', 'test', 'testing', 'debug', 'debugging', 'deploy',
  'optimize', 'optimise', 'maintain', 'document', 'documentation', 'research',
  'troubleshoot', 'deliver', 'delivery', 'review', 'interpersonal', 'written',
  'verbal', 'proactive', 'curious', 'enthusiastic', 'passionate', 'reliable',
]);

// ============================================================================
// 2. MARKET LOCALE, DATES, TIMEZONES & CURRENCY
// ============================================================================

export function marketCopy(market: Market) {
  if (market === 'India') {
    return {
      cvLabel: 'Resume / CV',
      orgLabel: 'Organization',
      honoursLabel: 'Percentage / CGPA',
      programLabel: 'Program',
      currencySymbol: '₹',
      primaryZone: 'Asia/Kolkata',
      primaryZoneAbbr: 'IST',
      secondaryZone: 'Europe/London',
      secondaryZoneAbbr: 'GMT/BST',
    };
  }
  return {
    cvLabel: 'CV',
    orgLabel: 'Organisation',
    honoursLabel: 'Degree Classification',
    programLabel: 'Programme',
    currencySymbol: '£',
    primaryZone: 'Europe/London',
    primaryZoneAbbr: 'GMT/BST',
    secondaryZone: 'Asia/Kolkata',
    secondaryZoneAbbr: 'IST',
  };
}

export function formatDateDDMMYYYY(input: string | Date | null | undefined): string {
  if (!input) return '—';
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return '—';
    const d = String(input.getDate()).padStart(2, '0');
    const m = String(input.getMonth() + 1).padStart(2, '0');
    const y = input.getFullYear();
    return `${d}/${m}/${y}`;
  }
  const trimmed = String(input).trim();
  if (!trimmed) return '—';
  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
  const ym = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (ym) return `${ym[2]}/${ym[1]}`;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, '0');
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const y = parsed.getFullYear();
    return `${d}/${m}/${y}`;
  }
  return trimmed;
}

export function formatClosingDateDualZone(dateStr: string, market: Market): {
  primary: string;
  secondary: string;
  isPast: boolean;
  daysLeft: number | null;
} {
  if (!dateStr || !dateStr.trim()) {
    return { primary: 'No closing date', secondary: '', isPast: false, daysLeft: null };
  }
  const trimmed = dateStr.trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);

  // If date-only, assume end-of-day in the job's market timezone
  let dateObj: Date;
  if (isDateOnly) {
    // UK end of day 23:59 UTC/London, India end of day 23:59 +05:30
    dateObj = market === 'India'
      ? new Date(`${trimmed}T23:59:00+05:30`)
      : new Date(`${trimmed}T23:59:00Z`);
  } else {
    dateObj = new Date(trimmed);
  }

  if (Number.isNaN(dateObj.getTime())) {
    return { primary: trimmed, secondary: '', isPast: false, daysLeft: null };
  }

  const fmt = (tz: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(dateObj);

  const ukStr = fmt('Europe/London');
  const inStr = fmt('Asia/Kolkata');

  const now = Date.now();
  const diffMs = dateObj.getTime() - now;
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  return market === 'India'
    ? { primary: inStr, secondary: ukStr, isPast: diffMs < 0, daysLeft }
    : { primary: ukStr, secondary: inStr, isPast: diffMs < 0, daysLeft };
}

export function formatSalaryDisplay(
  job: Pick<JobRecord, 'market' | 'salaryRaw' | 'salaryMin' | 'salaryMax' | 'salaryCurrency' | 'salaryPeriod'>,
  exchangeRateGbpToInr: number
): { primary: string; converted: string } {
  const min = job.salaryMin;
  const max = job.salaryMax;
  if (min == null && max == null) {
    return { primary: job.salaryRaw || 'Not stated', converted: '' };
  }
  const lo = min ?? max!;
  const hi = max ?? min!;
  const annualLo = job.salaryPeriod === 'monthly' ? lo * 12 : lo;
  const annualHi = job.salaryPeriod === 'monthly' ? hi * 12 : hi;

  if (job.salaryCurrency === 'GBP') {
    const fmtGbp = (n: number) => `£${Math.round(n).toLocaleString('en-GB')}`;
    const rangeStr = annualLo === annualHi ? fmtGbp(annualLo) : `${fmtGbp(annualLo)} – ${fmtGbp(annualHi)}`;
    const primary = job.salaryPeriod === 'monthly'
      ? `${rangeStr}/yr (${fmtGbp(lo)}/mo)`
      : `${rangeStr}/yr`;
    const inrLoLpa = (annualLo * exchangeRateGbpToInr) / 100000;
    const inrHiLpa = (annualHi * exchangeRateGbpToInr) / 100000;
    const converted = inrLoLpa === inrHiLpa
      ? `≈ ₹${inrLoLpa.toFixed(1)} LPA`
      : `≈ ₹${inrLoLpa.toFixed(1)}–${inrHiLpa.toFixed(1)} LPA`;
    return { primary, converted };
  } else {
    const lpaLo = annualLo / 100000;
    const lpaHi = annualHi / 100000;
    const rangeLpa = lpaLo === lpaHi ? `₹${lpaLo.toFixed(1)} LPA` : `₹${lpaLo.toFixed(1)}–${lpaHi.toFixed(1)} LPA`;
    const primary = job.salaryPeriod === 'monthly'
      ? `${rangeLpa} (₹${Math.round(lo).toLocaleString('en-IN')}/mo)`
      : rangeLpa;
    const gbpLo = annualLo / (exchangeRateGbpToInr || 107.5);
    const gbpHi = annualHi / (exchangeRateGbpToInr || 107.5);
    const converted = Math.round(gbpLo) === Math.round(gbpHi)
      ? `≈ £${Math.round(gbpLo).toLocaleString('en-GB')}/yr`
      : `≈ £${Math.round(gbpLo).toLocaleString('en-GB')}–£${Math.round(gbpHi).toLocaleString('en-GB')}/yr`;
    return { primary, converted };
  }
}

// ============================================================================
// 3. SALARY PARSER & JOB METADATA PATTERN MATCHER
// ============================================================================

export interface ParsedSalary {
  raw: string;
  min: number | null;
  max: number | null;
  currency: 'GBP' | 'INR';
  period: 'annual' | 'monthly';
}

export function parseSalaryText(text: string, hintMarket?: Market): ParsedSalary {
  const clean = text.replace(/\u00a0/g, ' ');

  // 1. UK GBP patterns: £28,000 to £32,000 | £35k - £42k | GBP 40,000 | £2,500 per month
  const gbpRangeRegex = /(?:£|GBP\s*)(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k)?\s*(?:to|-|–|—)\s*(?:£|GBP\s*)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k)?(?:\s*(?:per\s+month|\/month|pcm|monthly|per\s+annum|\/yr|\/year|p\.a\.|pa|annually))?/i;
  const gbpSingleRegex = /(?:£|GBP\s*)(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k)?\s*(?:per\s+month|\/month|pcm|monthly|per\s+annum|\/yr|\/year|p\.a\.|pa|annually|salary|stipend)?/i;

  // 2. India LPA / Lakh patterns: 8 - 12 LPA | 12.5 lakh per annum | 10-14 lakhs CTC
  const lpaRangeRegex = /(?:₹|INR|Rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:to|-|–|—)\s*(?:₹|INR|Rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:LPA|lakhs?\s*(?:per\s*annum|p\.a\.|pa|ctc)?|lac(?:s)?\s*(?:per\s*annum|p\.a\.|pa)?)/i;
  const lpaSingleRegex = /(?:₹|INR|Rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:LPA|lakhs?\s*(?:per\s*annum|p\.a\.|pa|ctc)?|lac(?:s)?\s*(?:per\s*annum|p\.a\.|pa)?)/i;

  // 3. India monthly stipend / INR absolute CTC: ₹25,000 stipend per month | INR 12,00,000 CTC
  const inrMonthlyRegex = /(?:₹|INR|Rs\.?\s*)(\d{1,3}(?:,\d{2,3})+|\d+)\s*(k)?\s*(?:stipend\s*)?(?:per\s*month|\/month|pm|p\.m\.|monthly)/i;
  const inrCtcRegex = /(?:₹|INR|Rs\.?\s*)(\d{1,2},\d{2},\d{3}|\d{1,3}(?:,\d{3})+)\s*(?:CTC|per\s*annum|p\.a\.|pa|annually)?/i;

  const num = (val: string, k?: string) => {
    const n = parseFloat(val.replace(/,/g, ''));
    return k ? n * 1000 : n;
  };

  // Prefer explicit currency markers first
  const lpaRange = clean.match(lpaRangeRegex);
  if (lpaRange) {
    const a = parseFloat(lpaRange[1]) * 100000;
    const b = parseFloat(lpaRange[2]) * 100000;
    return { raw: lpaRange[0].trim(), min: Math.min(a, b), max: Math.max(a, b), currency: 'INR', period: 'annual' };
  }

  const lpaSingle = clean.match(lpaSingleRegex);
  if (lpaSingle) {
    const a = parseFloat(lpaSingle[1]) * 100000;
    return { raw: lpaSingle[0].trim(), min: a, max: a, currency: 'INR', period: 'annual' };
  }

  const inrMonthly = clean.match(inrMonthlyRegex);
  if (inrMonthly) {
    const a = num(inrMonthly[1], inrMonthly[2]);
    return { raw: inrMonthly[0].trim(), min: a, max: a, currency: 'INR', period: 'monthly' };
  }

  const gbpRange = clean.match(gbpRangeRegex);
  if (gbpRange) {
    let a = num(gbpRange[1], gbpRange[2]);
    let b = num(gbpRange[3], gbpRange[4]);
    // Handle "£28 to £32k" where only second has k
    if (!gbpRange[2] && gbpRange[4] && a < 500) a *= 1000;
    const isMonthly = /per\s+month|\/month|pcm|monthly/i.test(gbpRange[0]);
    return { raw: gbpRange[0].trim(), min: Math.min(a, b), max: Math.max(a, b), currency: 'GBP', period: isMonthly ? 'monthly' : 'annual' };
  }

  const gbpSingle = clean.match(gbpSingleRegex);
  if (gbpSingle) {
    const a = num(gbpSingle[1], gbpSingle[2]);
    if (a >= 500) {
      const isMonthly = /per\s+month|\/month|pcm|monthly/i.test(gbpSingle[0]);
      return { raw: gbpSingle[0].trim(), min: a, max: a, currency: 'GBP', period: isMonthly ? 'monthly' : 'annual' };
    }
  }

  const inrCtc = clean.match(inrCtcRegex);
  if (inrCtc) {
    const a = num(inrCtc[1]);
    if (a >= 10000) {
      return { raw: inrCtc[0].trim(), min: a, max: a, currency: 'INR', period: 'annual' };
    }
  }

  return {
    raw: '',
    min: null,
    max: null,
    currency: hintMarket === 'India' ? 'INR' : 'GBP',
    period: 'annual',
  };
}

export function parseDateExpression(text: string): string {
  // ISO YYYY-MM-DD
  const iso = text.match(/\b(202[4-9]|203\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) return iso[0];

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](202[4-9]|203\d)\b/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  // "14 December 2026" or "14th Dec 2026"
  const months: Record<string, string> = {
    jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
    apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
    aug: '08', august: '08', sep: '09', sept: '09', september: '09', oct: '10',
    october: '10', nov: '11', november: '11', dec: '12', december: '12',
  };

  const dMonY = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(202[4-9]|203\d)\b/i);
  if (dMonY) {
    const m = months[dMonY[2].toLowerCase()];
    if (m) return `${dMonY[3]}-${m}-${dMonY[1].padStart(2, '0')}`;
  }

  const monDY = text.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(202[4-9]|203\d)\b/i);
  if (monDY) {
    const m = months[monDY[1].toLowerCase()];
    if (m) return `${monDY[3]}-${m}-${monDY[2].padStart(2, '0')}`;
  }

  return '';
}

export function extractJobMetadata(
  description: string,
  url: string,
  source: string,
  settings: AppSettings,
  preExtracted?: Partial<{ title: string; company: string; location: string; salaryRaw: string; closingDate: string }>
) {
  const lower = description.toLowerCase();

  // Infer market
  let ukSignals = 0;
  let indiaSignals = 0;
  if (/£|\bgbp\b|\bunited kingdom\b|\buk\b|\bgradcracker\b|\bbrightnetwork\b|\btargetjobs\b|\b2:1\b|\bskilled worker\b/i.test(description + ' ' + source + ' ' + url)) {
    ukSignals += 2;
  }
  if (/₹|\binr\b|\blpa\b|\blakh|\bctc\b|\bindia\b|\bnaukri\b|\bcgpa\b|\bfresher\b/i.test(description + ' ' + source + ' ' + url)) {
    indiaSignals += 2;
  }
  for (const city of settings.preferredCities.UK) {
    if (city.canonical.toLowerCase() !== 'remote') {
      const names = [city.canonical, ...city.aliases];
      if (names.some((n) => lower.includes(n.toLowerCase()))) ukSignals += 1;
    }
  }
  for (const city of settings.preferredCities.India) {
    if (city.canonical.toLowerCase() !== 'remote') {
      const names = [city.canonical, ...city.aliases];
      if (names.some((n) => lower.includes(n.toLowerCase()))) indiaSignals += 1;
    }
  }
  const market: Market = indiaSignals > ukSignals ? 'India' : 'UK';

  const lines = description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Title
  let title = preExtracted?.title?.trim() || '';
  if (!title) {
    const titleLabel = description.match(/^(?:job\s*title|role|position)\s*[:\-–]\s*(.+)$/im);
    if (titleLabel) {
      title = titleLabel[1].trim();
    } else if (lines.length > 0) {
      title = lines[0].slice(0, 100);
    }
  }

  // Company
  let company = preExtracted?.company?.trim() || '';
  if (!company) {
    const compLabel = description.match(/^(?:company|employer|organisation|organization)\s*[:\-–]\s*(.+)$/im);
    if (compLabel) {
      company = compLabel[1].trim();
    } else {
      const aboutComp = description.match(/\b(?:about|join)\s+([A-Z][A-Za-z0-9&.\- ]{1,45})(?:\s+is\b|\s+are\b|,|\.)/);
      if (aboutComp) company = aboutComp[1].trim();
    }
  }

  // Location
  let location = preExtracted?.location?.trim() || '';
  if (!location) {
    const locLabel = description.match(/^(?:location|office|city|workplace)\s*[:\-–]\s*(.+)$/im);
    if (locLabel) {
      location = locLabel[1].trim().slice(0, 80);
    } else {
      const allCities = [...settings.preferredCities.UK, ...settings.preferredCities.India];
      for (const c of allCities) {
        const names = [c.canonical, ...c.aliases];
        const found = names.find((n) => new RegExp(`\\b${escapeRegex(n)}\\b`, 'i').test(description));
        if (found) {
          location = c.canonical;
          break;
        }
      }
    }
  }

  // Salary
  const salarySourceText = preExtracted?.salaryRaw ? `${preExtracted.salaryRaw}\n${description}` : description;
  const parsedSalary = parseSalaryText(salarySourceText, market);

  // Closing date
  let closingDate = preExtracted?.closingDate ? parseDateExpression(preExtracted.closingDate) : '';
  if (!closingDate) {
    const closeLine = description.match(/(?:closing\s*date|apply\s*by|application\s*deadline|deadline|applications\s*close)\s*[:\-–]?\s*([^\n]{4,50})/i);
    if (closeLine) {
      closingDate = parseDateExpression(closeLine[1]);
    }
  }

  return {
    market,
    title,
    company,
    location,
    salaryRaw: parsedSalary.raw || preExtracted?.salaryRaw || '',
    salaryMin: parsedSalary.min,
    salaryMax: parsedSalary.max,
    salaryCurrency: parsedSalary.currency,
    salaryPeriod: parsedSalary.period,
    closingDate,
  };
}

// ============================================================================
// 4. EXTRACTED CV PROFILE BUILDER & ACHIEVEMENT LINE EXTRACTOR
// ============================================================================

export function extractProfileFromCvText(rawText: string): {
  fullName: string;
  email: string;
  phone: string;
  locationUk: string;
  locationIndia: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  educationLevel: string;
  jobTitles: string[];
  skills: SkillItem[];
  keywords: string[];
  eligibilityUpdates: {
    degreeClass?: string;
    percentage?: string;
    cgpa?: string;
  };
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const email = rawText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
  const phone =
    rawText.match(/(?:\+?\d{1,3}[\s\-]?)?(?:\(?\d{3,5}\)?[\s\-]?)?\d{3,5}[\s\-]?\d{4,6}/)?.[0]?.trim() ||
    '';
  const linkedinUrl =
    rawText.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[^\s,;)|]+/i)?.[0] ||
    (rawText.match(/(?:www\.)?linkedin\.com\/in\/[^\s,;)|]+/i)?.[0]
      ? `https://${rawText.match(/(?:www\.)?linkedin\.com\/in\/[^\s,;)|]+/i)![0]}`
      : '');
  const githubUrl =
    rawText.match(/https?:\/\/(?:www\.)?github\.com\/[^\s,;)|]+/i)?.[0] ||
    (rawText.match(/(?:www\.)?github\.com\/[^\s,;)|]+/i)?.[0]
      ? `https://${rawText.match(/(?:www\.)?github\.com\/[^\s,;)|]+/i)![0]}`
      : '');
  const allUrls = rawText.match(/https?:\/\/[^\s,;)|]+/gi) || [];
  const portfolioUrl =
    allUrls.find(
      (u) => !/linkedin\.com|github\.com|mailto:/i.test(u)
    ) || '';

  type SectionKey =
    | 'header'
    | 'summary'
    | 'skills'
    | 'education'
    | 'experience'
    | 'projects'
    | 'certifications';

  const buckets: Record<SectionKey, string[]> = {
    header: [],
    summary: [],
    skills: [],
    education: [],
    experience: [],
    projects: [],
    certifications: [],
  };

  const headingMap: Array<{ key: SectionKey; regex: RegExp }> = [
    { key: 'summary', regex: /^(?:summary|profile|professional\s+summary|objective|about(?:\s+me)?)$/i },
    {
      key: 'skills',
      regex: /^(?:skills|technical\s+skills|core\s+competencies|technologies|tools\s*(?:&|and)?\s*(?:technologies|skills))$/i,
    },
    { key: 'education', regex: /^(?:education|academic\s+background|qualifications)$/i },
    {
      key: 'experience',
      regex: /^(?:experience|work\s+experience|relevant\s+experience|employment(?:\s+history)?|internships?)$/i,
    },
    {
      key: 'projects',
      regex: /^(?:projects|personal\s+projects|academic\s+projects|key\s+projects|selected\s+projects)$/i,
    },
    { key: 'certifications', regex: /^(?:certifications?|certificates|awards|licences?)$/i },
  ];

  let current: SectionKey = 'header';
  for (const line of lines) {
    const cleanedHeading = line.replace(/[:\-_#*]+$/g, '').trim();
    const matched = cleanedHeading.length < 48 ? headingMap.find((h) => h.regex.test(cleanedHeading)) : undefined;
    if (matched) {
      current = matched.key;
      continue;
    }
    buckets[current].push(line);
  }

  const fullName =
    buckets.header.find(
      (l) =>
        !l.includes('@') &&
        !/https?:/i.test(l) &&
        !/\+?\d{6,}/.test(l) &&
        l.length >= 3 &&
        l.length <= 55 &&
        /^[A-Za-z .'\-]+$/.test(l)
    ) || '';

  // Location hints
  let locationUk = '';
  const ukLocMatch = rawText.match(
    /\b(London|Manchester|Cambridge|Bristol|Edinburgh|Oxford|Birmingham|Leeds|Loughborough|Glasgow|Sheffield|Coventry|Cranfield|United Kingdom)\b(?:,\s*(?:UK|United Kingdom))?/i
  );
  if (ukLocMatch) {
    locationUk = ukLocMatch[0].includes('United Kingdom') || /\bUK\b/i.test(ukLocMatch[0])
      ? ukLocMatch[0]
      : `${ukLocMatch[1]}, United Kingdom`;
  }

  let locationIndia = '';
  const inLocMatch = rawText.match(
    /\b(Bengaluru|Bangalore|Gurugram|Gurgaon|Hyderabad|Mumbai|Pune|Chennai|Noida|New Delhi|Delhi)\b(?:,\s*India)?/i
  );
  if (inLocMatch) {
    locationIndia = inLocMatch[0].includes('India') ? inLocMatch[0] : `${inLocMatch[1]}, India`;
  }

  // Education level
  let educationLevel = '';
  const degreePatterns = [
    /\b(Ph\.?D|Doctorate)(?:\s+in\s+[A-Za-z &,]{3,55})?/i,
    /\b(M\.?Sc|M\.?Eng|M\.?Tech|Master(?:'s)?(?:\s+of\s+Science)?)(?:\s+in\s+[A-Za-z &,]{3,60})?/i,
    /\b(B\.?Eng|B\.?Tech|B\.?Sc|B\.?E\.?|Bachelor(?:'s)?)(?:\s+(?:of\s+Engineering|of\s+Technology|of\s+Science))?(?:\s+in\s+[A-Za-z &,]{3,60})?/i,
  ];
  const eduSearchText = [...buckets.education, ...buckets.summary, ...lines.slice(0, 20)].join('\n');
  for (const pat of degreePatterns) {
    const m = eduSearchText.match(pat);
    if (m) {
      educationLevel = m[0].replace(/\s+/g, ' ').trim().slice(0, 90);
      break;
    }
  }

  // Eligibility hints from CV text
  const eligibilityUpdates: { degreeClass?: string; percentage?: string; cgpa?: string } = {};
  const degClassMatch = rawText.match(/\b(1st|First\s+Class|2:1|Upper\s+Second|2:2|Distinction|Merit)\b/i);
  if (degClassMatch) eligibilityUpdates.degreeClass = degClassMatch[1];
  const cgpaMatch = rawText.match(/\bCGPA\s*[:\-]?\s*(\d(?:\.\d{1,2})?)/i);
  if (cgpaMatch) eligibilityUpdates.cgpa = cgpaMatch[1];
  const pctMatch = rawText.match(/\b(\d{2}(?:\.\d+)?)\s*%\b/);
  if (pctMatch && Number(pctMatch[1]) >= 40 && Number(pctMatch[1]) <= 100) {
    eligibilityUpdates.percentage = pctMatch[1];
  }

  // Job titles
  const jobTitles: string[] = [];
  const seenTitles = new Set<string>();
  const roleWordRe =
    /\b(engineer|developer|intern|researcher|analyst|scientist|specialist|associate|graduate|architect|consultant|technician|lead)\b/i;
  for (const line of [...buckets.experience, ...buckets.header]) {
    if (/^[•\-*▪–]/.test(line)) continue;
    const candidate = line
      .split(/\s*[|—–@]\s*|\s+\bat\b\s+/i)[0]
      .replace(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}.*$/i, '')
      .replace(/\b20\d{2}\s*[-–]\s*(?:20\d{2}|Present|Current).*$/i, '')
      .trim();
    if (
      candidate.length >= 5 &&
      candidate.length <= 70 &&
      roleWordRe.test(candidate) &&
      !seenTitles.has(candidate.toLowerCase())
    ) {
      seenTitles.add(candidate.toLowerCase());
      jobTitles.push(candidate);
      if (jobTitles.length >= 8) break;
    }
  }

  // Skills extraction: first parse explicit Skills section, then scan full text for recognized tech/qualification hints
  const skills: SkillItem[] = [];
  const seenSkill = new Set<string>();
  const pushSkill = (name: string) => {
    const clean = name.trim().replace(/^[-•*▪–\s]+|[-•*▪–\s.;:]+$/g, '');
    if (!clean || clean.length < 2 || clean.length > 48) return;
    const lower = clean.toLowerCase();
    if (STOP_WORDS.has(lower) || seenSkill.has(lower)) return;
    seenSkill.add(lower);
    skills.push({
      id: `sk-${skills.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      category: categorizeTerm(lower),
    });
  };

  for (const line of buckets.skills) {
    const stripped = line.replace(/^[•\-*▪–]\s*/, '').replace(/^[A-Za-z &/]{2,32}:\s*/, '');
    for (const part of stripped.split(/[,|•·;/]+/)) {
      pushSkill(part);
    }
  }

  // Also capture multi-word well-known technical phrases and unigrams across full CV text
  const multiWordTech = [
    'ros 2', 'ros2', 'machine learning', 'deep learning', 'computer vision',
    'control systems', 'control engineering', 'reinforcement learning', 'embedded systems',
    'sensor fusion', 'path planning', 'motion planning', 'finite element',
    'rest api', 'unit testing', 'continuous integration', 'natural language processing',
  ];
  const lowerAll = rawText.toLowerCase();
  for (const phrase of multiWordTech) {
    if (lowerAll.includes(phrase)) {
      pushSkill(phrase.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bRos\b/i, 'ROS'));
    }
  }

  const tokens = tokenize(rawText);
  for (const tok of tokens) {
    if (TECH_TOOLS_HINTS.has(tok) || (QUALIFICATION_HINTS.has(tok) && /^(msc|beng|b\.?tech|b\.?e\.?|meng|mtech|phd|2:1|1st)$/i.test(tok))) {
      const pretty =
        tok.length <= 4 && /^[a-z0-9+.#]+$/.test(tok)
          ? tok.toUpperCase()
          : tok.charAt(0).toUpperCase() + tok.slice(1);
      pushSkill(pretty);
    }
  }

  // Extract domain keywords (non-stopword CV terms not already duplicated or top repeated terms)
  const termCounts = new Map<string, { display: string; count: number }>();
  for (const tok of tokens) {
    if (tok.length < 3 || STOP_WORDS.has(tok) || /^\d+$/.test(tok)) continue;
    const existing = termCounts.get(tok);
    if (existing) existing.count += 1;
    else termCounts.set(tok, { display: tok, count: 1 });
  }
  const keywords = Array.from(termCounts.entries())
    .filter(([tok, info]) => !seenSkill.has(tok) && (info.count >= 2 || VERB_SOFT_HINTS.has(tok) || QUALIFICATION_HINTS.has(tok)))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 35)
    .map(([tok]) => tok);

  return {
    fullName,
    email,
    phone,
    locationUk,
    locationIndia,
    linkedinUrl,
    githubUrl,
    portfolioUrl,
    educationLevel,
    jobTitles,
    skills: skills.slice(0, 45),
    keywords,
    eligibilityUpdates,
  };
}

export function extractCvAchievementLines(cvText: string): string[] {
  if (!cvText || !cvText.trim()) return [];
  const rawLines = cvText.split(/\r?\n/);

  // Reconstruct wrapped bullet lines common in PDF text extraction
  const mergedLines: string[] = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const startsWithBullet = /^[•\-*▪–‣◦]\s+/.test(trimmed);
    const prev = mergedLines[mergedLines.length - 1];
    const looksLikeContinuation =
      prev &&
      !startsWithBullet &&
      /^[a-z0-9(%,]/.test(trimmed) &&
      !/[.!?]$/.test(prev) &&
      trimmed.length < 110;

    if (looksLikeContinuation) {
      mergedLines[mergedLines.length - 1] = `${prev} ${trimmed}`.replace(/\s+/g, ' ');
    } else {
      mergedLines.push(trimmed);
    }
  }

  const actionVerbRe =
    /\b(built|developed|designed|implemented|engineered|created|led|reduced|improved|increased|automated|tested|validated|optimised|optimized|integrated|deployed|simulated|trained|configured|programmed|researched|analysed|analyzed|achieved|delivered)\b/i;
  const headingNoiseRe =
    /^(?:summary|profile|skills|technical\s+skills|education|experience|work\s+experience|projects|certifications?|references?)$/i;

  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const line of mergedLines) {
    const isBullet = /^[•\-*▪–‣◦]\s+/.test(line);
    const clean = line.replace(/^[•\-*▪–‣◦]+\s*/, '').replace(/\s+/g, ' ').trim();
    if (clean.length < 28 || clean.length > 320) continue;
    if (headingNoiseRe.test(clean)) continue;
    if (/@|linkedin\.com|github\.com/i.test(clean) && !isBullet) continue;
    if (!isBullet && !actionVerbRe.test(clean)) continue;

    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(clean);
    }
  }

  return candidates;
}

// ============================================================================
// 5. NORMALISATION, STEMMING, ALIASES & KEYWORD EXTRACTION
// ============================================================================

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const norm = normalizeText(text);
  // Keep tech symbols like c++, c#, .net, node.js, ci/cd, 2:1, b.tech, b.e., m.sc
  const matches = norm.match(/[a-z]+\+\+|[a-z]+#|[a-z0-9]+(?:[.+/#:\-][a-z0-9]+)*/g);
  return matches ? matches.map((t) => t.replace(/^[.\-/]+|[.\-/]+$/g, '')).filter(Boolean) : [];
}

export function stemToken(token: string): string {
  // Preserve short tokens, degree notations, and well-known tech terms
  if (token.length <= 3 || /[0-9+#./:]/.test(token)) return token;
  if (TECH_TOOLS_HINTS.has(token) && !token.endsWith('s')) return token;

  let w = token;
  if (w.endsWith('ies') && w.length > 5) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('sses') && w.length > 6) w = w.slice(0, -2);
  else if (w.endsWith('ing') && w.length > 6) {
    w = w.slice(0, -3);
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) w = w.slice(0, -1);
  } else if (w.endsWith('ed') && w.length > 5) {
    w = w.slice(0, -2);
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) w = w.slice(0, -1);
  } else if (w.endsWith('ment') && w.length > 7) w = w.slice(0, -4);
  else if (w.endsWith('tion') && w.length > 7) w = w.slice(0, -4) + 't';
  else if (w.endsWith('ness') && w.length > 7) w = w.slice(0, -4);
  else if (w.endsWith('able') && w.length > 7) w = w.slice(0, -4);
  else if (w.endsWith('ly') && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith('es') && w.length > 5 && !w.endsWith('ses')) w = w.slice(0, -2);
  else if (w.endsWith('s') && w.length > 4 && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    w = w.slice(0, -1);
  }
  return w;
}

export function buildAliasEquivalenceMap(aliases: AliasPair[]): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>();
  const addLink = (a: string, b: string) => {
    const na = normalizeText(a);
    const nb = normalizeText(b);
    if (!na || !nb) return;
    const setA = groups.get(na) || new Set([na]);
    const setB = groups.get(nb) || new Set([nb]);
    const merged = new Set([...setA, ...setB]);
    for (const item of merged) groups.set(item, merged);
  };
  for (const pair of aliases) {
    addLink(pair.from, pair.to);
  }
  return groups;
}

export function expandWithAliases(term: string, aliasMap: Map<string, Set<string>>): string[] {
  const norm = normalizeText(term);
  const variants = new Set<string>([norm]);
  const direct = aliasMap.get(norm);
  if (direct) {
    for (const v of direct) variants.add(v);
  }
  // Also expand single-word tokens inside multi-word phrases if any match
  const parts = norm.split(' ');
  if (parts.length > 1) {
    parts.forEach((p, idx) => {
      const pSet = aliasMap.get(p);
      if (pSet) {
        for (const pv of pSet) {
          const copy = [...parts];
          copy[idx] = pv;
          variants.add(copy.join(' '));
        }
      }
    });
  }
  return Array.from(variants);
}

export function categorizeTerm(normTerm: string): SkillCategory {
  const tokens = normTerm.split(' ');
  if (tokens.some((t) => TECH_TOOLS_HINTS.has(t))) return 'Tools & technical skills';
  if (tokens.some((t) => QUALIFICATION_HINTS.has(t))) return 'Qualifications';
  if (tokens.some((t) => VERB_SOFT_HINTS.has(t))) return 'Verbs & soft skills';
  return 'Other';
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

interface ExtractedJobTerm {
  term: string;
  normalized: string;
  stemmed: string;
  count: number;
  required: boolean;
  desirable: boolean;
  inTitleOrReq: boolean;
  sourceSentence: string;
  category: SkillCategory;
}

export function extractJobTerms(jobTitle: string, description: string): ExtractedJobTerm[] {
  const sentences = splitSentences(description);
  const titleNorm = normalizeText(jobTitle);

  const reqMarkers = /\b(essential|required|must\s+have|mandatory|minimum|prerequisites?|requirements?)\b/i;
  const desMarkers = /\b(desirable|preferred|nice\s+to\s+have|bonus|plus|advantageous|optional)\b/i;

  let currentSectionMode: 'neutral' | 'required' | 'desirable' = 'neutral';

  const map = new Map<string, ExtractedJobTerm>();

  const addCandidate = (
    rawPhrase: string,
    sentence: string,
    isRequired: boolean,
    isDesirable: boolean,
    inTitleOrReq: boolean
  ) => {
    const norm = normalizeText(rawPhrase);
    if (!norm || norm.length < 2) return;
    const words = norm.split(' ');
    if (words.every((w) => STOP_WORDS.has(w))) return;
    if (STOP_WORDS.has(words[0]) || STOP_WORDS.has(words[words.length - 1])) return;
    if (/^\d+$/.test(norm)) return;

    // Filter noisy generic phrases
    const stemmed = words.map(stemToken).join(' ');
    const existing = map.get(norm);
    if (existing) {
      existing.count += 1;
      if (isRequired) existing.required = true;
      if (isDesirable) existing.desirable = true;
      if (inTitleOrReq) existing.inTitleOrReq = true;
    } else {
      map.set(norm, {
        term: rawPhrase,
        normalized: norm,
        stemmed,
        count: 1,
        required: isRequired,
        desirable: isDesirable,
        inTitleOrReq,
        sourceSentence: sentence.slice(0, 220),
        category: categorizeTerm(norm),
      });
    }
  };

  // Process title tokens first
  const titleTokens = tokenize(jobTitle);
  for (let n = 1; n <= Math.min(3, titleTokens.length); n++) {
    for (let i = 0; i <= titleTokens.length - n; i++) {
      const phrase = titleTokens.slice(i, i + n).join(' ');
      addCandidate(phrase, jobTitle, false, false, true);
    }
  }

  for (const sentence of sentences) {
    // Check if sentence is a section header switching required/desirable context
    if (sentence.length < 70 && reqMarkers.test(sentence) && !desMarkers.test(sentence)) {
      currentSectionMode = 'required';
    } else if (sentence.length < 70 && desMarkers.test(sentence)) {
      currentSectionMode = 'desirable';
    }

    const tokens = tokenize(sentence);
    const hasReqCue = reqMarkers.test(sentence);
    const hasDesCue = desMarkers.test(sentence);
    const sentenceRequired = hasReqCue || (currentSectionMode === 'required' && !hasDesCue);
    const sentenceDesirable = hasDesCue || (currentSectionMode === 'desirable' && !hasReqCue);
    const inTitleOrReq = sentenceRequired || titleNorm.includes(normalizeText(sentence));

    for (let i = 0; i < tokens.length; i++) {
      // Proximity check (±12 tokens) for essential/required vs desirable
      const windowStart = Math.max(0, i - 12);
      const windowEnd = Math.min(tokens.length, i + 13);
      const windowText = tokens.slice(windowStart, windowEnd).join(' ');
      const localReq = reqMarkers.test(windowText) || sentenceRequired;
      const localDes = !localReq && (desMarkers.test(windowText) || sentenceDesirable);

      for (let n = 1; n <= 3; n++) {
        if (i + n > tokens.length) break;
        const slice = tokens.slice(i, i + n);
        const phrase = slice.join(' ');
        // Keep meaningful 1-3 word terms:
        // For unigrams, require non-stopword and length >= 2 (or known tech symbol)
        if (n === 1) {
          if (STOP_WORDS.has(phrase)) continue;
          if (phrase.length < 2 && !['c', 'r'].includes(phrase)) continue;
          addCandidate(phrase, sentence, localReq, localDes, inTitleOrReq);
        } else {
          // For 2-3 word phrases, require at least one domain/meaningful token and no stopwords at ends
          if (STOP_WORDS.has(slice[0]) || STOP_WORDS.has(slice[slice.length - 1])) continue;
          const meaningfulCount = slice.filter((w) => !STOP_WORDS.has(w)).length;
          if (meaningfulCount >= 2) {
            addCandidate(phrase, sentence, localReq, localDes, inTitleOrReq);
          }
        }
      }
    }
  }

  // Deduplicate overlapping n-grams only by keeping significant phrases; limit to top 80 terms by relevance
  const all = Array.from(map.values());
  // Score importance for ranking
  return all
    .filter((t) => {
      const cat = t.category;
      if (cat !== 'Other') return true;
      return t.required || t.count >= 2 || t.inTitleOrReq;
    })
    .sort((a, b) => {
      const impA = (a.required ? 4 : 0) + (a.inTitleOrReq ? 2 : 0) + Math.min(a.count, 5) + (a.category === 'Tools & technical skills' ? 1.5 : 0);
      const impB = (b.required ? 4 : 0) + (b.inTitleOrReq ? 2 : 0) + Math.min(b.count, 5) + (b.category === 'Tools & technical skills' ? 1.5 : 0);
      return impB - impA;
    })
    .slice(0, 65);
}

// ============================================================================
// 6. PROFILE TEXT CORPUS & CV STRUCTURE CHECK
// ============================================================================

export function buildProfileCorpus(profile: ProfileData) {
  const skillNames = profile.skills.map((s) => s.name).filter(Boolean);

  // Build corpus from stored extracted/edited profile fields (never directly from raw cvExtractedText)
  // so editing skills, keywords, job titles, or education level on the Profile page updates scores & ATS reports.
  const fullText = [
    profile.educationLevel,
    ...profile.jobTitles,
    ...skillNames,
    ...profile.keywords,
    profile.locationUk,
    profile.locationIndia,
    profile.eligibility.degreeClass,
    profile.eligibility.percentage ? `${profile.eligibility.percentage}%` : '',
    profile.eligibility.cgpa ? `${profile.eligibility.cgpa} cgpa` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const normFull = normalizeText(fullText);
  const fullTokens = tokenize(fullText);
  const stemmedTokens = new Set(fullTokens.map(stemToken));

  const cvPhrases: { raw: string; norm: string; stemmed: string }[] = [];
  for (const s of [...skillNames, ...profile.keywords, ...profile.jobTitles]) {
    const n = normalizeText(s);
    if (n) {
      cvPhrases.push({ raw: s, norm: n, stemmed: tokenize(s).map(stemToken).join(' ') });
    }
  }
  for (let i = 0; i < fullTokens.length; i++) {
    for (let n = 1; n <= 3; n++) {
      if (i + n > fullTokens.length) break;
      const slice = fullTokens.slice(i, i + n);
      const raw = slice.join(' ');
      cvPhrases.push({ raw, norm: raw, stemmed: slice.map(stemToken).join(' ') });
    }
  }

  return { fullText, normFull, fullTokens, stemmedTokens, cvPhrases, skillNames };
}

export function runCvStructureCheck(profile: ProfileData): CvStructureIssue[] {
  const issues: CvStructureIssue[] = [];

  // 1. Original CV uploaded
  const hasFile = Boolean(profile.cvFile && profile.cvFile.filename);
  issues.push({
    check: 'Uploaded CV File',
    status: hasFile ? 'Pass' : 'Warning',
    detail: hasFile
      ? `Original file "${profile.cvFile!.filename}" (${Math.max(1, Math.round(profile.cvFile!.sizeBytes / 1024))} KB) is attached.`
      : 'No PDF or DOCX CV uploaded yet. Upload your CV on the Profile page.',
  });

  // 2. Contact details
  const missingContact = [
    !profile.fullName.trim() && 'Full name',
    !profile.email.trim() && 'Email',
    !profile.phone.trim() && 'Phone',
  ].filter(Boolean);
  issues.push({
    check: 'Contact Details',
    status: missingContact.length === 0 ? 'Pass' : 'Warning',
    detail:
      missingContact.length === 0
        ? 'Name, email, and phone are populated in your profile.'
        : `Incomplete contact fields: ${missingContact.join(', ')}.`,
  });

  // 3. Extracted sections in CV text
  const text = profile.cvExtractedText || '';
  const hasEdu = /\b(education|university|msc|beng|b\.?tech|b\.?e\.?|degree)\b/i.test(text) || Boolean(profile.educationLevel.trim());
  const hasExpOrProj = /\b(experience|internship|project|engineer|developed|built)\b/i.test(text) || profile.jobTitles.length > 0;
  const hasSkills = profile.skills.length > 0;
  issues.push({
    check: 'Standard CV Sections',
    status: hasEdu && hasExpOrProj && hasSkills ? 'Pass' : 'Warning',
    detail:
      hasEdu && hasExpOrProj && hasSkills
        ? 'Education, Skills, and Experience/Projects signals were detected.'
        : `Missing profile signals: ${[!hasSkills && 'Skills', !hasEdu && 'Education', !hasExpOrProj && 'Experience/Projects'].filter(Boolean).join(', ')}.`,
  });

  // 4. Extracted profile keywords & achievement lines
  const lines = extractCvAchievementLines(text);
  issues.push({
    check: 'Extracted Keywords & Achievements',
    status: profile.skills.length > 0 && (profile.keywords.length > 0 || lines.length > 0) ? 'Pass' : 'Warning',
    detail:
      profile.skills.length > 0 && (profile.keywords.length > 0 || lines.length > 0)
        ? `${profile.skills.length} skills, ${profile.keywords.length} keywords, and ${lines.length} achievement line(s) extracted.`
        : 'Upload a text-based PDF/DOCX or review extracted skills and keywords on the Profile page.',
  });

  return issues;
}

// ============================================================================
// 7. UK VISA WORDING SCAN, SALARY CHECK, EXPIRY & ELIGIBILITY RULES
// ============================================================================

export function scanVisaWording(description: string): WordingScanResult {
  const sentences = splitSentences(description);

  const doesNotSponsorPatterns = [
    /\b(?:unable|cannot|can'?t|not\s+able|do\s+not|does\s+not|will\s+not|won'?t)\s+(?:to\s+)?(?:provide\s+|offer\s+)?(?:visa\s+)?sponsorship\b/i,
    /\bno\s+(?:visa\s+)?sponsorship(?:\s+(?:is\s+)?(?:available|offered|provided))?\b/i,
    /\bsponsorship\s+(?:is\s+)?not\s+(?:available|offered|provided|possible)\b/i,
    /\bmust\s+not\s+require\s+(?:visa\s+)?sponsorship\b/i,
    /\bwithout\s+(?:the\s+need\s+for\s+|requiring\s+)?(?:visa\s+)?sponsorship\b/i,
  ];

  const sponsorsPatterns = [
    /\b(?:visa\s+)?sponsorship\s+(?:is\s+)?(?:available|offered|provided|can\s+be\s+arranged)\b/i,
    /\b(?:we|company)\s+(?:can|will|do)\s+(?:offer|provide)?\s*(?:visa\s+)?sponsorship\b/i,
    /\bcertificate\s+of\s+sponsorship\b/i,
    /\bskilled\s+worker\s+(?:visa\s+)?sponsorship\b/i,
    /\b(?:we|company)\s+(?:also\s+)?(?:are\s+)?(?:a\s+)?(?:licensed\s+)?sponsors?\b/i,
    /\bhappily\s+sponsor\b|\bwill\s+sponsor\b|\bsponsor\s+(?:candidates|visas|applicants)\b/i,
  ];

  const rtwPatterns = [
    /\bright\s+to\s+work\s+in\s+the\s+uk\b/i,
    /\bunrestricted\s+right\s+to\s+work\b/i,
    /\beligible\s+to\s+work\s+in\s+the\s+uk\b/i,
    /\bvalid\s+uk\s+work\s+authorisation\b|\bvalid\s+uk\s+work\s+authorization\b/i,
  ];

  for (const s of sentences) {
    if (doesNotSponsorPatterns.some((r) => r.test(s))) {
      return {
        status: 'Does not sponsor',
        triggeringSentence: s,
        note: 'Job explicitly states sponsorship is unavailable or restricted.',
      };
    }
  }

  for (const s of sentences) {
    if (sponsorsPatterns.some((r) => r.test(s))) {
      return {
        status: 'Sponsors',
        triggeringSentence: s,
        note: 'Job wording indicates visa sponsorship is supported.',
      };
    }
  }

  for (const s of sentences) {
    if (rtwPatterns.some((r) => r.test(s))) {
      return {
        status: 'Right to work required',
        triggeringSentence: s,
        note: 'Requires UK right to work — unclear whether a Graduate visa (without Skilled Worker sponsorship) is accepted.',
      };
    }
  }

  return {
    status: 'Not mentioned',
    triggeringSentence: '',
    note: 'No explicit visa or right-to-work statement detected in the job text.',
  };
}

export function checkUkSalaryThreshold(
  job: Pick<JobRecord, 'market' | 'salaryMin' | 'salaryMax' | 'salaryCurrency' | 'salaryPeriod' | 'socGoingRateGbp'>,
  settings: AppSettings
): SalaryCheckResult {
  const sortedThresholds = [...settings.salaryThresholds].sort(
    (a, b) => (b.effectiveFrom || '').localeCompare(a.effectiveFrom || '')
  );
  const matchingThreshold = sortedThresholds[0] || {
    label: 'Skilled Worker General Threshold',
    amountGbp: 41700,
  };

  const baseThreshold = matchingThreshold.amountGbp;
  const socRate = job.socGoingRateGbp && job.socGoingRateGbp > 0 ? job.socGoingRateGbp : null;
  const effectiveRequired = socRate ? Math.max(baseThreshold, socRate) : baseThreshold;

  if (job.market !== 'UK') {
    return {
      status: 'Unknown',
      annualSalaryGbp: null,
      applicableThresholdGbp: baseThreshold,
      thresholdLabel: matchingThreshold.label,
      socGoingRateGbp: socRate,
      effectiveRequiredGbp: effectiveRequired,
      reason: 'India market role — UK Skilled Worker salary threshold check applies to UK roles.',
    };
  }

  if (job.salaryMin == null && job.salaryMax == null) {
    return {
      status: 'Unknown',
      annualSalaryGbp: null,
      applicableThresholdGbp: baseThreshold,
      thresholdLabel: matchingThreshold.label,
      socGoingRateGbp: socRate,
      effectiveRequiredGbp: effectiveRequired,
      reason: 'No GBP salary parsed from the job posting.',
    };
  }

  const rawMax = job.salaryMax ?? job.salaryMin!;
  const rawMin = job.salaryMin ?? job.salaryMax!;
  const annualMax = job.salaryPeriod === 'monthly' ? rawMax * 12 : rawMax;
  const annualMin = job.salaryPeriod === 'monthly' ? rawMin * 12 : rawMin;
  const annualGbp =
    job.salaryCurrency === 'GBP'
      ? annualMax
      : annualMax / (settings.exchangeRateGbpToInr || 107.5);
  const annualMinGbp =
    job.salaryCurrency === 'GBP'
      ? annualMin
      : annualMin / (settings.exchangeRateGbpToInr || 107.5);

  if (annualMinGbp >= effectiveRequired) {
    return {
      status: 'Meets',
      annualSalaryGbp: annualGbp,
      applicableThresholdGbp: baseThreshold,
      thresholdLabel: matchingThreshold.label,
      socGoingRateGbp: socRate,
      effectiveRequiredGbp: effectiveRequired,
      reason: `Salary meets £${effectiveRequired.toLocaleString('en-GB')} (${matchingThreshold.label}${socRate ? ` / SOC rate £${socRate.toLocaleString('en-GB')}` : ''}).`,
    };
  }

  if (annualGbp >= effectiveRequired) {
    return {
      status: 'Meets',
      annualSalaryGbp: annualGbp,
      applicableThresholdGbp: baseThreshold,
      thresholdLabel: matchingThreshold.label,
      socGoingRateGbp: socRate,
      effectiveRequiredGbp: effectiveRequired,
      reason: `Upper salary band (£${Math.round(annualGbp).toLocaleString('en-GB')}) meets £${effectiveRequired.toLocaleString('en-GB')}; lower band (£${Math.round(annualMinGbp).toLocaleString('en-GB')}) is below.`,
    };
  }

  return {
    status: 'Below',
    annualSalaryGbp: annualGbp,
    applicableThresholdGbp: baseThreshold,
    thresholdLabel: matchingThreshold.label,
    socGoingRateGbp: socRate,
    effectiveRequiredGbp: effectiveRequired,
    reason: `Max annual salary (£${Math.round(annualGbp).toLocaleString('en-GB')}) is below £${effectiveRequired.toLocaleString('en-GB')} (${matchingThreshold.label}${socRate ? ` / SOC rate £${socRate.toLocaleString('en-GB')}` : ''}).`,
  };
}

export function runEligibilityChecks(description: string, profile: ProfileData): EligibilityRuleResult[] {
  const sentences = splitSentences(description);
  const results: EligibilityRuleResult[] = [];

  // 1. Minimum degree classification (UK: 1st, 2:1, 2:2, 3rd)
  const degreeRank = (cls: string): number => {
    const c = cls.toLowerCase();
    if (/\b(1st|first\s+class)\b/.test(c)) return 4;
    if (/\b(2:1|2\.1|upper\s+second)\b/.test(c)) return 3;
    if (/\b(2:2|2\.2|lower\s+second)\b/.test(c)) return 2;
    if (/\b(3rd|third\s+class)\b/.test(c)) return 1;
    return 0;
  };
  const degSentence = sentences.find((s) => /\b(1st|first\s+class|2:1|2\.1|upper\s+second|2:2|2\.2|lower\s+second)\b/i.test(s));
  if (degSentence) {
    const reqRank = degreeRank(degSentence);
    const profRank = degreeRank(profile.eligibility.degreeClass);
    results.push({
      rule: 'Minimum Degree Classification',
      status: profRank === 0 ? 'Unclear' : profRank >= reqRank ? 'Meets' : 'Does not meet',
      triggeringSentence: degSentence,
      detail:
        profRank === 0
          ? `Set your degree classification in Profile to compare (profile currently "${profile.eligibility.degreeClass || 'unset'}").`
          : `Profile (${profile.eligibility.degreeClass}) vs requirement.`,
    });
  } else {
    results.push({
      rule: 'Minimum Degree Classification',
      status: 'Unclear',
      triggeringSentence: '',
      detail: 'No UK degree classification (e.g. 2:1, 1st) explicitly specified.',
    });
  }

  // 2. Minimum percentage or CGPA
  const pctMatch = sentences.find((s) => /\b(?:minimum|at\s+least|min\.?|above|>|>=)?\s*(\d{2}(?:\.\d+)?)\s*(?:%|percent)\b/i.test(s) && /\b(degree|grade|marks|aggregate|score|cgpa|percentage|academic|10th|12th|b\.?tech|b\.?e\.?|graduate)\b/i.test(s));
  const cgpaMatch = sentences.find((s) => /\b(\d(?:\.\d{1,2})?)\s*(?:\/\s*10)?\s*cgpa\b|\bcgpa\s*(?:of|above|>=|:)?\s*(\d(?:\.\d{1,2})?)/i.test(s));
  if (pctMatch || cgpaMatch) {
    const s = (pctMatch || cgpaMatch)!;
    let status: EligibilityRuleResult['status'] = 'Unclear';
    let detail = '';
    if (pctMatch) {
      const m = pctMatch.match(/\b(\d{2}(?:\.\d+)?)\s*(?:%|percent)\b/i);
      const reqPct = m ? parseFloat(m[1]) : 0;
      const profPct = parseFloat(profile.eligibility.percentage);
      if (!Number.isNaN(profPct) && reqPct > 0) {
        status = profPct >= reqPct ? 'Meets' : 'Does not meet';
        detail = `Profile ${profPct}% vs required ${reqPct}%.`;
      } else {
        detail = `Required ${reqPct}%; percentage not set in Profile.`;
      }
    } else if (cgpaMatch) {
      const m = cgpaMatch.match(/\b(\d(?:\.\d{1,2})?)\s*(?:\/\s*10)?\s*cgpa\b|\bcgpa\s*(?:of|above|>=|:)?\s*(\d(?:\.\d{1,2})?)/i);
      const reqCgpa = m ? parseFloat(m[1] || m[2]) : 0;
      const profCgpa = parseFloat(profile.eligibility.cgpa);
      if (!Number.isNaN(profCgpa) && reqCgpa > 0) {
        status = profCgpa >= reqCgpa ? 'Meets' : 'Does not meet';
        detail = `Profile CGPA ${profCgpa} vs required ${reqCgpa}.`;
      } else {
        detail = `Required CGPA ${reqCgpa}; CGPA not set in Profile.`;
      }
    }
    results.push({
      rule: 'Minimum Percentage / CGPA',
      status,
      triggeringSentence: s,
      detail,
    });
  } else {
    results.push({
      rule: 'Minimum Percentage / CGPA',
      status: 'Unclear',
      triggeringSentence: '',
      detail: 'No minimum percentage or CGPA threshold detected.',
    });
  }

  // 3. Graduation date windows
  const gradSentence = sentences.find((s) =>
    /\b(?:graduat(?:ing|ed|ion)|class\s+of|batch\s+of)\b.*\b(202[2-9])\b|\b(202[2-9])\b.*\b(?:graduate|batch|passout)\b/i.test(s)
  );
  if (gradSentence) {
    const years = Array.from(gradSentence.matchAll(/\b(202[2-9])\b/g)).map((m) => parseInt(m[1], 10));
    const profYearMatch = profile.eligibility.graduationDate.match(/\b(202[0-9])\b/);
    const profYear = profYearMatch ? parseInt(profYearMatch[1], 10) : null;
    results.push({
      rule: 'Graduation Date Window',
      status: profYear == null ? 'Unclear' : years.includes(profYear) ? 'Meets' : 'Does not meet',
      triggeringSentence: gradSentence,
      detail:
        profYear == null
          ? `Job references ${years.join('/')}; set graduation date in Profile.`
          : `Profile graduation year ${profYear} vs job window (${years.join(', ')}).`,
    });
  } else {
    results.push({
      rule: 'Graduation Date Window',
      status: 'Unclear',
      triggeringSentence: '',
      detail: 'No explicit graduation year window detected.',
    });
  }

  // 4. Final-year-only wording
  const finalYearSentence = sentences.find((s) =>
    /\b(?:final\s+year\s+(?:students?|only)|penultimate\s+year|currently\s+enrolled\s+(?:in|studying)|must\s+be\s+(?:a\s+)?current\s+student)\b/i.test(s)
  );
  if (finalYearSentence) {
    results.push({
      rule: 'Final-Year / Enrolled-Only Wording',
      status: profile.eligibility.finalYearOnlyEligible ? 'Meets' : 'Does not meet',
      triggeringSentence: finalYearSentence,
      detail: profile.eligibility.finalYearOnlyEligible
        ? 'Profile is marked eligible for final-year / enrolled-only roles.'
        : 'Job appears restricted to current/final-year students.',
    });
  } else {
    results.push({
      rule: 'Final-Year / Enrolled-Only Wording',
      status: 'Meets',
      triggeringSentence: '',
      detail: 'No final-year-only restriction detected.',
    });
  }

  // 5. Citizenship & security clearance requirements
  const citizenSentence = sentences.find((s) =>
    /\b(?:british\s+citizen|uk\s+nationals?\s+only|security\s+clearance|sc\s+clearance|dv\s+clearance|baseline\s+personnel\s+security|5\s+years?\s+(?:uk\s+)?residency|indian\s+citizen|citizens?\s+only)\b/i.test(s)
  );
  if (citizenSentence) {
    const nat = profile.nationality.toLowerCase();
    const requiresBritish = /\b(?:british\s+citizen|uk\s+nationals?\s+only|sc\s+clearance|dv\s+clearance|5\s+years?\s+(?:uk\s+)?residency)\b/i.test(citizenSentence);
    const requiresIndian = /\bindian\s+citizen\b/i.test(citizenSentence);
    let status: EligibilityRuleResult['status'] = 'Unclear';
    if (requiresBritish) {
      status = nat.includes('british') || nat.includes('uk') ? 'Meets' : 'Does not meet';
    } else if (requiresIndian) {
      status = nat.includes('india') ? 'Meets' : 'Unclear';
    }
    results.push({
      rule: 'Citizenship & Clearance',
      status,
      triggeringSentence: citizenSentence,
      detail: `Profile nationality: ${profile.nationality || 'Unset'}.`,
    });
  } else {
    results.push({
      rule: 'Citizenship & Clearance',
      status: 'Unclear',
      triggeringSentence: '',
      detail: 'No explicit citizenship or security clearance requirement detected.',
    });
  }

  return results;
}

// ============================================================================
// 8. DETERMINISTIC SCORING (0-100) & ATS GAP REPORT
// ============================================================================


function isKnownSkillTerm(norm: string): boolean {
  if (isGenericSkillTerm(norm)) return false;
  // Role names such as "software engineer" describe the job, not a skill.
  if (/\bengineer(?:ing|s)?$/.test(norm)) return false;
  return isSpecificTechnicalTerm(norm) || TECH_TOOLS_HINTS.has(norm);
}

// ============================================================================
// SPONSORSHIP NEED (derived from the profile nationality)
// ============================================================================
export function homeMarketsForNationality(nationality: string): Market[] {
  const n = (nationality || '').toLowerCase();
  const home: Market[] = [];
  if (/\b(british|uk|united kingdom|english|scottish|welsh|northern irish|irish|ireland)\b/.test(n)) home.push('UK');
  if (/\b(indian|india)\b/.test(n)) home.push('India');
  return home;
}

export function sponsorshipNeededFor(nationality: string, market: Market): boolean {
  if (!nationality.trim()) return market === 'UK';
  return !homeMarketsForNationality(nationality).includes(market);
}

const PRIORITY_STOP = new Set(['the','and','for','with','that','this','are','but','not','you','have','has','want','roles','role','jobs','job','prefer','preferably','only','any','from','into','than','more','less','also','like','need','should','must','please','near','work','working']);

/** Turns the free-text "what should JobDeck prioritise" box into a small, deterministic bonus (0 to 8). */
export function priorityBonus(job: JobRecord, text: string): number {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return 0;
  const hay = `${job.title} ${job.company} ${job.location} ${job.description} ${job.salaryRaw || ''}`.toLowerCase();
  let pts = 0;

  if (/\b(sponsor|sponsorship|visa)\b/.test(raw) && scanVisaWording(job.description).status === 'Sponsors') pts += 3;
  if (/\bremote|work from home|wfh\b/.test(raw) && /\bremote|work from home|wfh\b/.test(hay)) pts += 2;
  if (/\bhybrid\b/.test(raw) && /\bhybrid\b/.test(hay)) pts += 2;
  if (/\b(salary|pay|paid|well[- ]paid|compensation)\b/.test(raw) && (job.salaryMin || job.salaryMax || /[£₹]\s?\d/.test(job.salaryRaw || ''))) pts += 1;

  const words = Array.from(new Set(raw.replace(/[^a-z0-9+#.\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !PRIORITY_STOP.has(w))));
  let hits = 0;
  for (const w of words) {
    if (new RegExp(`(?:^|[^a-z0-9])${escapeRegex(w)}`, 'i').test(hay)) hits++;
  }
  if (words.length > 0) pts += Math.min(3, (hits / Math.min(words.length, 6)) * 3);

  return Math.round(Math.min(8, pts) * 10) / 10;
}

export function analyzeJob(job: JobRecord, profile: ProfileData, settings: AppSettings): JobAnalysis {
  const aliasMap = buildAliasEquivalenceMap(settings.aliases);
  const corpus = buildProfileCorpus(profile);
  const extracted = extractJobTerms(job.title, job.description);

  const atsTerms: AtsTermAnalysis[] = extracted.map((item) => {
    const variants = expandWithAliases(item.normalized, aliasMap);

    // 1. Exact check against normalized CV text or skill names
    const exactMatch = variants.find((v) => {
      if (v === item.normalized) {
        const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(v)}(?:$|[^a-z0-9])`, 'i');
        return re.test(corpus.normFull);
      }
      return false;
    });

    if (exactMatch) {
      return {
        term: item.term,
        normalized: item.normalized,
        count: item.count,
        required: item.required,
        inTitleOrReq: item.inTitleOrReq,
        importanceScore:
          (item.required ? 4 : 0) + (item.inTitleOrReq ? 2 : 0) + Math.min(item.count, 5),
        matchStatus: 'Found exactly',
        matchedCvWording: item.normalized,
        category: item.category,
        sourceSentence: item.sourceSentence,
        suggestedSection:
          item.category === 'Qualifications'
            ? 'Education'
            : item.category === 'Verbs & soft skills'
            ? 'Experience / Projects bullets'
            : 'Skills',
      };
    }

    // 2. Variant check via alias OR stemmed phrase
    let variantWording = '';
    for (const v of variants) {
      if (v !== item.normalized) {
        const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(v)}(?:$|[^a-z0-9])`, 'i');
        if (re.test(corpus.normFull)) {
          variantWording = v;
          break;
        }
      }
    }
    if (!variantWording) {
      const stemMatch = corpus.cvPhrases.find((cp) => cp.stemmed === item.stemmed && cp.norm !== item.normalized);
      if (stemMatch) {
        variantWording = stemMatch.raw;
      }
    }

    if (!variantWording && !item.normalized.includes(' ') && item.normalized.length >= 5) {
      // Word families: "robot" is found by "robotics", "automation" by "automated".
      const root = item.normalized.slice(0, Math.max(5, item.normalized.length - 2));
      const hit = corpus.fullTokens.find((tok) => tok.length >= 5 && (tok.startsWith(root) || root.startsWith(tok.slice(0, Math.max(5, tok.length - 2)))));
      if (hit) variantWording = hit;
    }

    if (variantWording) {
      return {
        term: item.term,
        normalized: item.normalized,
        count: item.count,
        required: item.required,
        inTitleOrReq: item.inTitleOrReq,
        importanceScore:
          (item.required ? 4 : 0) + (item.inTitleOrReq ? 2 : 0) + Math.min(item.count, 5),
        matchStatus: 'Found as a variant',
        matchedCvWording: variantWording,
        category: item.category,
        sourceSentence: item.sourceSentence,
        suggestedSection:
          item.category === 'Qualifications'
            ? 'Education'
            : item.category === 'Verbs & soft skills'
            ? 'Experience / Projects bullets'
            : 'Skills',
      };
    }

    return {
      term: item.term,
      normalized: item.normalized,
      count: item.count,
      required: item.required,
      inTitleOrReq: item.inTitleOrReq,
      importanceScore:
        (item.required ? 4 : 0) + (item.inTitleOrReq ? 2 : 0) + Math.min(item.count, 5),
      matchStatus: 'Missing',
      matchedCvWording: '',
      category: item.category,
      sourceSentence: item.sourceSentence,
      suggestedSection:
        item.category === 'Qualifications'
          ? 'Education'
          : item.category === 'Verbs & soft skills'
          ? 'Experience / Projects bullets'
          : 'Skills',
    };
  });

  // Keep the report readable: drop generic words ("control", "design", "engineer") and
  // the long word combinations the term extractor produces. A term stays when it is a
  // specific technical term or tool, one of my own skills, or a short required term.
  {
    const mySkills = new Set(profile.skills.map((sk) => normalizeText(sk.name)));
    for (let i = atsTerms.length - 1; i >= 0; i--) {
      const t = atsTerms[i];
      const words = t.normalized.split(' ').length;
      const startsWithMarker = /^(essential|required|desirable|preferred|minimum|mandatory|bonus|plus|requirements?|responsibilities)\b/.test(t.normalized);
      const keep =
        !startsWithMarker &&
        !isGenericSkillTerm(t.normalized) &&
        (isKnownSkillTerm(t.normalized) ||
          mySkills.has(t.normalized) ||
          (t.required && words <= 2 && t.category !== 'Other'));
      if (!keep) atsTerms.splice(i, 1);
    }
  }

  // Sort ATS terms by importance descending
  atsTerms.sort((a, b) => b.importanceScore - a.importanceScore || b.count - a.count);

  const requiredTerms = atsTerms.filter((t) => t.required);
  const requiredFound = requiredTerms.filter((t) => t.matchStatus !== 'Missing');
  const requiredCoveragePct =
    requiredTerms.length === 0 ? 100 : Math.round((requiredFound.length / requiredTerms.length) * 100);

  // Scoring weights (normalised so the components always add up to 100).
  // Weights saved before scoring v2 have no "relevance" value; those use the v2 defaults.
  const V2 = { relevance: 30, skills: 28, tfidf: 10, level: 12, location: 15, bonus: 5 };
  const stored = settings.scoringWeights;
  const w = stored.relevance === undefined ? V2 : { relevance: stored.relevance, ...stored };
  const totalWeight = w.relevance + w.skills + w.tfidf + w.level + w.location + w.bonus || 100;
  const normW = {
    relevance: (w.relevance / totalWeight) * 100,
    skills: (w.skills / totalWeight) * 100,
    tfidf: (w.tfidf / totalWeight) * 100,
    level: (w.level / totalWeight) * 100,
    location: (w.location / totalWeight) * 100,
    bonus: (w.bonus / totalWeight) * 100,
  };

  // Component 0: Role relevance (is this job in my field at all?)
  const signature = buildProfileSignature(profile);
  const relevance = computeRelevance(job, signature);
  const relevanceRatio = Math.pow(Math.max(0, Math.min(1, (relevance.score - 0.08) / 0.62)), 0.9);
  const relevanceScore = Math.round(relevanceRatio * normW.relevance * 10) / 10;

  // Component 1: Skills match. Only specific technical terms count, and the
  // denominator has a floor so one matching word can never give a perfect score.
  const profileSkillNames = new Set(profile.skills.map((sk) => sk.name.toLowerCase().trim()));
  const skillPool = atsTerms.filter(
    (t) => isKnownSkillTerm(t.normalized) || profileSkillNames.has(t.normalized)
  );
  let earnedSkillWeight = 0;
  let totalSkillWeight = 0;
  for (const t of skillPool) {
    const wt = t.required ? 2 : 1;
    totalSkillWeight += wt;
    if (t.matchStatus === 'Found exactly') earnedSkillWeight += wt;
    else if (t.matchStatus === 'Found as a variant') earnedSkillWeight += wt * 0.9;
  }
  // Short adverts (many job APIs only return a snippet) give little evidence, so the floor is lower for them.
  const SKILL_WEIGHT_FLOOR = Math.max(3, Math.min(8, job.description.length / 150));
  const skillsRatio = earnedSkillWeight / Math.max(totalSkillWeight, SKILL_WEIGHT_FLOOR);
  // A job that names many technical terms is judged on all of them; a thin job text is not rewarded.
  const skillsScore = Math.round(Math.min(1, skillsRatio * 1.35) * normW.skills * 10) / 10;

  // Component 2: TF-IDF Cosine Similarity (25% default)
  const canonicalizeTokens = (tokens: string[]) =>
    tokens
      .filter((t) => !STOP_WORDS.has(t))
      .map((t) => {
        const aliasSet = aliasMap.get(t);
        const canonical = aliasSet ? Array.from(aliasSet).sort()[0] : t;
        return stemToken(canonical);
      });

  const jobVecTokens = canonicalizeTokens(tokenize(`${job.title} ${job.description}`));
  const cvVecTokens = canonicalizeTokens(corpus.fullTokens);
  const tfJob = new Map<string, number>();
  const tfCv = new Map<string, number>();
  for (const t of jobVecTokens) tfJob.set(t, (tfJob.get(t) || 0) + 1);
  for (const t of cvVecTokens) tfCv.set(t, (tfCv.get(t) || 0) + 1);

  const vocab = new Set([...tfJob.keys(), ...tfCv.keys()]);
  let dot = 0;
  let magJob = 0;
  let magCv = 0;
  for (const term of vocab) {
    const jCount = tfJob.get(term) || 0;
    const cCount = tfCv.get(term) || 0;
    // Domain-weighted IDF proxy: rare/technical tokens receive higher weight
    const idf = TECH_TOOLS_HINTS.has(term) ? 1.8 : term.length > 5 ? 1.3 : 1.0;
    const wJob = jCount > 0 ? (1 + Math.log(jCount)) * idf : 0;
    const wCv = cCount > 0 ? (1 + Math.log(cCount)) * idf : 0;
    dot += wJob * wCv;
    magJob += wJob * wJob;
    magCv += wCv * wCv;
  }
  const cosine = magJob === 0 || magCv === 0 ? 0 : dot / (Math.sqrt(magJob) * Math.sqrt(magCv));
  const tfidfScore = Math.round(Math.min(1, cosine) * normW.tfidf * 10) / 10;

  // Component 3: Level fit (10% default)
  const fullJobStr = `${job.title} ${job.description}`;
  const hasEntryWording = /\b(graduate|early\s+careers?|placement|fresher|trainee|graduate\s+engineer\s+trainee|entry[\s\-]level|junior|intern(?:ship)?|0\s*(?:to|-|–)\s*[12]\s*years?|new\s+grad)\b/i.test(fullJobStr);
  const expYearsMatches = Array.from(fullJobStr.matchAll(/\b(\d+)\s*\+?\s*(?:to\s+\d+\s*)?years?(?:\s+of)?\s+(?:relevant\s+|industry\s+|commercial\s+|professional\s+)?experience\b/gi));
  const maxRequiredYears = expYearsMatches.reduce((acc, m) => Math.max(acc, parseInt(m[1], 10)), 0);
  const hasSeniorTitle = /\b(senior|sr\.|staff|principal|lead|architect|director|vp|head\s+of|manager)\b/i.test(job.title);

  let levelRatio = 0.45;
  let levelReason = 'Neutral level wording';
  if (maxRequiredYears > 2 || hasSeniorTitle) {
    levelRatio = maxRequiredYears >= 5 || hasSeniorTitle ? 0.1 : 0.3;
    levelReason = maxRequiredYears > 2 ? `Penalised: requests ${maxRequiredYears}+ years experience` : 'Penalised: senior/lead title wording';
  } else if (hasEntryWording) {
    levelRatio = 1.0;
    levelReason = 'Rewarded: entry-level / graduate / 0–2 years wording';
  }
  const levelScore = Math.round(levelRatio * normW.level * 10) / 10;

  // Component 4: Location fit (10% default)
  const marketCities = settings.preferredCities[job.market] || [];
  const jobLocNorm = normalizeText(job.location);
  const userLocNorm = normalizeText(job.market === 'UK' ? profile.locationUk : profile.locationIndia);

  let locationRatio = 0;
  let locationReason = 'Location not in preferred cities list';
  if (!jobLocNorm) {
    locationRatio = 0.5;
    locationReason = 'Job location unspecified';
  } else if (/\bremote\b/i.test(jobLocNorm)) {
    locationRatio = 1.0;
    locationReason = 'Remote role';
  } else {
    const matchedCity = marketCities.find((c) => {
      const names = [c.canonical, ...c.aliases].map(normalizeText);
      return names.some((n) => jobLocNorm.includes(n));
    });
    if (matchedCity) {
      locationRatio = 1.0;
      locationReason = `Matches preferred city (${matchedCity.canonical})`;
    } else if (userLocNorm && (jobLocNorm.includes(userLocNorm.split(',')[0]) || userLocNorm.includes(jobLocNorm))) {
      locationRatio = 1.0;
      locationReason = 'Matches profile location';
    } else if (/\bhybrid\b/i.test(jobLocNorm)) {
      locationRatio = 0.5;
      locationReason = 'Hybrid outside preferred city list';
    }
  }
  const locationScore = Math.round(locationRatio * normW.location * 10) / 10;

  // Component 5: Manual bonus (5% default)
  const clampedBonus = Math.max(0, Math.min(5, Number(job.manualBonus) || 0));
  const bonusScore = Math.round((clampedBonus / 5) * normW.bonus * 10) / 10;

  let rawTotal = relevanceScore + skillsScore + tfidfScore + levelScore + locationScore + bonusScore;

  // Plain-English priorities from the search wizard: deterministic keyword cues, up to +8.
  const priority = priorityBonus(job, settings.fetchSettings?.searchPlan?.prioritiseText || '');
  rawTotal += priority;

  // Local AI fit (scored at the end of a run) is blended in by the chosen percentage.
  let aiNote = '';
  const llmCfg = settings.fetchSettings?.llm;
  if (llmCfg?.enabled && typeof job.aiFit === 'number' && llmCfg.aiWeightPct > 0) {
    const w = Math.max(0, Math.min(100, llmCfg.aiWeightPct)) / 100;
    rawTotal = rawTotal * (1 - w) + job.aiFit * w;
    aiNote = `AI fit ${job.aiFit}/100 counts for ${Math.round(w * 100)}% of this score${job.aiFitReason ? `: ${job.aiFitReason}` : ''}`;
  }

  // Visa sponsorship: derived from the profile nationality for the job's country.
  const needsSponsorship = sponsorshipNeededFor(profile.nationality, job.market);
  const visaScan = scanVisaWording(job.description);
  let sponsorshipNote = '';
  if (needsSponsorship && visaScan.status === 'Does not sponsor') {
    rawTotal *= 0.5;
    sponsorshipNote = 'Reduced: the advert says it does not sponsor visas and your nationality needs sponsorship here.';
  } else if (needsSponsorship && visaScan.status === 'Right to work required') {
    rawTotal *= 0.85;
    sponsorshipNote = 'Reduced slightly: the advert asks for existing right to work.';
  }

  // Jobs from the wrong field are capped, whatever else they match.
  if (relevance.score < 0.15) rawTotal = Math.min(rawTotal, 30);
  else if (relevance.score < 0.3) rawTotal = Math.min(rawTotal, 55);

  const total = Math.min(100, Math.round(rawTotal * 10) / 10);

  const score: ScoreBreakdown = {
    total,
    relevanceScore,
    relevanceMax: Math.round(normW.relevance * 10) / 10,
    relevanceReason: relevance.reason,
    sponsorshipNote,
    aiNote,
    skillsScore,
    skillsMax: Math.round(normW.skills * 10) / 10,
    tfidfScore,
    tfidfMax: Math.round(normW.tfidf * 10) / 10,
    levelScore,
    levelMax: Math.round(normW.level * 10) / 10,
    levelReason,
    locationScore,
    locationMax: Math.round(normW.location * 10) / 10,
    locationReason,
    bonusScore,
    bonusMax: Math.round(normW.bonus * 10) / 10,
    matchedTerms: atsTerms.filter((t) => t.matchStatus !== 'Missing').map((t) => t.term),
    missingTerms: atsTerms.filter((t) => t.matchStatus === 'Missing').map((t) => t.term),
  };

  return {
    score,
    atsTerms,
    requiredCoveragePct,
    requiredFoundCount: requiredFound.length,
    requiredTotalCount: requiredTerms.length,
    wordingScan: visaScan,
    salaryCheck: checkUkSalaryThreshold(job, settings),
    eligibilityRules: runEligibilityChecks(job.description, profile),
    cvStructureIssues: runCvStructureCheck(profile),
  };
}

// ============================================================================
// 9. HOME OFFICE SPONSOR CSV PARSER & FUZZY MATCHER
// ============================================================================

export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.,'"()\[\]{}\-_/\\]/g, ' ')
    .replace(/\b(limited|ltd|plc|llp|inc|incorporated|corp|corporation|co|company|uk|group|holdings|services|solutions|international|global|technologies|technology)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = (s: string) => {
    const map = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s.slice(i, i + 2);
      map.set(bg, (map.get(bg) || 0) + 1);
    }
    return map;
  };
  const mapA = bigrams(a);
  const mapB = bigrams(b);
  let overlap = 0;
  for (const [bg, countA] of mapA) {
    const countB = mapB.get(bg) || 0;
    overlap += Math.min(countA, countB);
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

export function classifySponsorCandidates(
  companyName: string,
  candidates: Array<{ organisationName: string; normalizedName: string; townCity: string; county: string; typeRating: string; route: string }>,
  totalSponsorsCount: number
): SponsorMatchResult {
  if (totalSponsorsCount === 0) {
    return { status: 'Register not uploaded', candidates: [] };
  }
  const target = normalizeCompanyName(companyName);
  if (!target) {
    return { status: 'Not found', candidates: [] };
  }
  const targetTokens = new Set(target.split(' ').filter((t) => t.length >= 2));

  const scored: SponsorMatchCandidate[] = candidates
    .map((c) => {
      const candNorm = c.normalizedName || normalizeCompanyName(c.organisationName);
      if (candNorm === target) {
        return { ...c, score: 1.0 };
      }
      const dice = diceSimilarity(target, candNorm);
      const candTokens = new Set(candNorm.split(' ').filter((t) => t.length >= 2));
      let shared = 0;
      for (const t of targetTokens) {
        if (candTokens.has(t)) shared += 1;
      }
      const tokenRatio = targetTokens.size === 0 ? 0 : shared / Math.max(targetTokens.size, candTokens.size);
      const containsBonus =
        target.length >= 4 && (candNorm.includes(target) || target.includes(candNorm)) ? 0.15 : 0;
      const score = Math.min(0.99, Math.max(dice, tokenRatio) + containsBonus);
      return {
        organisationName: c.organisationName,
        townCity: c.townCity,
        county: c.county,
        typeRating: c.typeRating,
        route: c.route,
        score: Math.round(score * 100) / 100,
      };
    })
    .filter((c) => c.score >= 0.58)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  if (scored.length === 0) {
    return { status: 'Not found', candidates: [] };
  }
  const top = scored[0].score;
  if (top >= 0.88) {
    return { status: 'Licensed sponsor', candidates: scored };
  }
  if (top >= 0.68) {
    return { status: 'Unsure', candidates: scored };
  }
  return { status: 'Not found', candidates: scored };
}

export function parseSponsorCsv(csvText: string): Array<{
  organisationName: string;
  normalizedName: string;
  townCity: string;
  county: string;
  typeRating: string;
  route: string;
}> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        // skip
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some((cell) => cell.length > 0)) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.toLowerCase());
  const findCol = (patterns: RegExp[]) => header.findIndex((h) => patterns.some((p) => p.test(h)));
  const orgIdx = findCol([/organisation\s*name/, /organization\s*name/, /^company$/, /^name$/]);
  const townIdx = findCol([/town\/city/, /town/, /city/]);
  const countyIdx = findCol([/county/]);
  const ratingIdx = findCol([/type\s*&?\s*rating/, /rating/, /tier/]);
  const routeIdx = findCol([/route/]);

  const effectiveOrgIdx = orgIdx >= 0 ? orgIdx : 0;
  const dedup = new Map<string, {
    organisationName: string;
    normalizedName: string;
    townCity: string;
    county: string;
    typeRating: string;
    route: string;
  }>();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const org = (r[effectiveOrgIdx] || '').trim();
    if (!org) continue;
    const norm = normalizeCompanyName(org);
    const route = routeIdx >= 0 ? (r[routeIdx] || '').trim() : '';
    const key = `${norm}|${route.toLowerCase()}`;
    if (!dedup.has(key)) {
      dedup.set(key, {
        organisationName: org,
        normalizedName: norm,
        townCity: townIdx >= 0 ? (r[townIdx] || '').trim() : '',
        county: countyIdx >= 0 ? (r[countyIdx] || '').trim() : '',
        typeRating: ratingIdx >= 0 ? (r[ratingIdx] || '').trim() : '',
        route,
      });
    }
  }

  return Array.from(dedup.values());
}

// ============================================================================
// 10. EXTRACTED ACHIEVEMENT LINE RANKER & COVER LETTER PLACEHOLDERS (NO AI)
// ============================================================================

export function formatNaturalList(items: string[]): string {
  const clean = items.map((s) => s.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
}

export function rankProfileBullets(
  job: JobRecord,
  profile: ProfileData,
  settings: AppSettings
): RankedBullet[] {
  const aliasMap = buildAliasEquivalenceMap(settings.aliases);
  const jobTerms = extractJobTerms(job.title, job.description).slice(0, 40);
  const cvLines = extractCvAchievementLines(profile.cvExtractedText);
  const sourceLabel = profile.cvFile?.filename || 'Uploaded CV';

  return cvLines
    .map((text, idx) => {
      const normBullet = normalizeText(text);
      const bulletStems = new Set(tokenize(text).map(stemToken));
      const matched: string[] = [];
      let score = 0;

      for (const jt of jobTerms) {
        const variants = expandWithAliases(jt.normalized, aliasMap);
        const exact = variants.some((v) => normBullet.includes(v));
        const stemmedHit = !exact && jt.stemmed.split(' ').every((s) => bulletStems.has(s));
        if (exact || stemmedHit) {
          matched.push(jt.term);
          score += jt.required ? 3 : 1.5;
          if (jt.category === 'Tools & technical skills') score += 1;
        }
      }

      // Slight preference for quantified achievements when keyword scores tie
      if (/\b\d+(?:\.\d+)?%|\b\d+\s*(?:ms|s|hz|fps|kg|mm|cm)\b/i.test(text)) {
        score += 0.3;
      }

      return {
        id: `cv-line-${idx}`,
        section: 'Uploaded CV',
        parentLabel: sourceLabel,
        text,
        relevanceScore: Math.round(score * 10) / 10,
        matchedKeywords: Array.from(new Set(matched)).slice(0, 6),
      };
    })
    .sort((a, b) => b.relevanceScore - a.relevanceScore);
}

export function renderCoverLetterPlaceholders(
  template: string,
  job: JobRecord,
  profile: ProfileData,
  analysis: JobAnalysis,
  rankedBullets: RankedBullet[]
): string {
  const topBullet =
    rankedBullets[0]?.text ||
    '[Upload your PDF or DOCX CV to extract the highest-scoring achievement line]';

  // Prefer matched technical skills & qualifications cleanly formatted in a natural list
  const matchedSkillCandidates = analysis.atsTerms
    .filter(
      (t) =>
        t.matchStatus !== 'Missing' &&
        (t.category === 'Tools & technical skills' || t.category === 'Qualifications')
    )
    .map((t) => t.term);

  const fallbackMatched =
    matchedSkillCandidates.length > 0
      ? matchedSkillCandidates
      : analysis.score.matchedTerms.length > 0
      ? analysis.score.matchedTerms
      : profile.skills.map((s) => s.name);

  // Deduplicate case-insensitively and cap at 6 items
  const uniqueSkills: string[] = [];
  const seenSkills = new Set<string>();
  for (const s of fallbackMatched) {
    const key = s.trim().toLowerCase();
    if (!key || seenSkills.has(key)) continue;
    seenSkills.add(key);
    uniqueSkills.push(s.trim());
    if (uniqueSkills.length >= 6) break;
  }

  const matchedSkills = formatNaturalList(uniqueSkills) || '[Key matched skills]';

  const replacements: Record<string, string> = {
    '{{company}}': job.company || '[Company]',
    '{{role}}': job.title || '[Role Title]',
    '{{location}}': job.location || (job.market === 'UK' ? 'United Kingdom' : 'India'),
    '{{fullName}}': profile.fullName || '[Your Name]',
    '{{email}}': profile.email || '[Email]',
    '{{phone}}': profile.phone || '[Phone]',
    '{{matchedSkills}}': matchedSkills,
    '{{topBullet}}': topBullet,
    '{{earliestStart}}': profile.eligibility.earliestStartDate
      ? formatDateDDMMYYYY(profile.eligibility.earliestStartDate)
      : 'immediately / as agreed',
    '{{date}}': formatDateDDMMYYYY(new Date()),
  };

  let out = template;
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }
  return out;
}

// ============================================================================
// 11. CLEAN JOB DESCRIPTION & MISSING SKILL SCORE-GAIN ESTIMATOR
// ============================================================================

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&mdash;': '—',
  '&bull;': '•',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&ldquo;': '“',
  '&rdquo;': '”',
};

export function cleanJobDescription(raw: string): string {
  if (!raw || !raw.trim()) return '';
  let text = String(raw);

  // Decode double-encoded or standard HTML entities first
  for (let pass = 0; pass < 2; pass++) {
    text = text
      .replace(/&(amp|lt|gt|quot|apos|nbsp|ndash|mdash|bull|lsquo|rsquo|ldquo|rdquo|#39);/gi, (m) => {
        return HTML_ENTITY_MAP[m.toLowerCase()] ?? m;
      })
      .replace(/&#(\d+);/g, (_, num) => {
        const code = Number(num);
        return code >= 32 && code <= 126 || (code >= 160 && code <= 8500)
          ? String.fromCharCode(code)
          : ' ';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = parseInt(hex, 16);
        return code >= 32 && code <= 126 || (code >= 160 && code <= 8500)
          ? String.fromCharCode(code)
          : ' ';
      });
  }

  // Convert structural HTML tags into readable formatting before stripping remaining tags
  text = text
    .replace(/<(?:script|style|noscript)[^>]*>[\s\S]*?<\/(?:script|style|noscript)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(?:li|p|div|section|article|tr|h[1-6]|ul|ol)>/gi, '\n')
    .replace(/<(?:h[1-6]|p|div)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  // Normalize lines and remove blank bloat while keeping paragraph structure
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim());

  const out: string[] = [];
  let blankStreak = 0;
  for (const line of lines) {
    if (!line) {
      blankStreak++;
      if (blankStreak === 1 && out.length > 0) {
        out.push('');
      }
      continue;
    }
    blankStreak = 0;
    out.push(line);
  }

  return out.join('\n').trim();
}

export interface MissingTermGain {
  term: string;
  normalized: string;
  category: SkillCategory;
  importanceScore: number;
  required: boolean;
  sourceSentence: string;
  delta: number;
  estimatedScore: number;
}

export function estimateMissingTermGains(
  job: JobRecord,
  profile: ProfileData,
  settings: AppSettings,
  currentAnalysis?: JobAnalysis
): MissingTermGain[] {
  const base = currentAnalysis || analyzeJob(job, profile, settings);
  const baseScore = base.score.total;
  const missing = base.atsTerms.filter((t) => t.matchStatus === 'Missing');
  if (missing.length === 0) return [];

  const seen = new Set<string>();
  const uniqueMissing: AtsTermAnalysis[] = [];
  for (const item of missing) {
    const key = item.normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueMissing.push(item);
  }

  // Evaluate top 30 by importance deterministically so UI stays instantaneous
  const candidates = uniqueMissing.slice(0, 30);

  return candidates
    .map((item, idx) => {
      const simProfile: ProfileData = {
        ...profile,
        skills: [
          ...profile.skills,
          {
            id: `sim-${idx}`,
            name: item.term,
            category: item.category,
          },
        ],
      };
      const simAnalysis = analyzeJob(job, simProfile, settings);
      const delta = Math.max(0, Math.round((simAnalysis.score.total - baseScore) * 10) / 10);
      return {
        term: item.term,
        normalized: item.normalized,
        category: item.category,
        importanceScore: item.importanceScore,
        required: item.required,
        sourceSentence: item.sourceSentence,
        delta,
        estimatedScore: simAnalysis.score.total,
      };
    })
    .sort((a, b) => {
      if (b.delta !== a.delta) return b.delta - a.delta;
      if (b.importanceScore !== a.importanceScore) return b.importanceScore - a.importanceScore;
      return a.term.localeCompare(b.term);
    });
}

