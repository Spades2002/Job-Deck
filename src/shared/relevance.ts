import type { JobRecord, ProfileData } from './types';

// ============================================================================
// ROLE RELEVANCE (deterministic, no AI)
//
// A job only scores well when it is in the same field as the person's CV.
// Generic words such as "control", "design" or "engineer" are not enough on
// their own: fields are recognised from specific phrases and tools, and the
// job title carries the most weight.
// ============================================================================

export type DomainId =
  | 'controls'
  | 'robotics'
  | 'embedded'
  | 'electrical'
  | 'mechanical'
  | 'software'
  | 'dataml'
  | 'otherEng';

export const DOMAIN_LABELS: Record<DomainId, string> = {
  controls: 'Control & automation',
  robotics: 'Robotics',
  embedded: 'Embedded & firmware',
  electrical: 'Electrical & electronics',
  mechanical: 'Mechanical & design',
  software: 'Software',
  dataml: 'Data, ML & AI',
  otherEng: 'Other engineering sectors',
};

// Specific phrases and tools per field. Matching is on whole words or phrases.
const DOMAIN_TERMS: Record<DomainId, string[]> = {
  controls: [
    'control system', 'control systems', 'control engineer', 'control engineering',
    'control and instrumentation', 'control & instrumentation', 'control theory',
    'motion control', 'process control', 'feedback control', 'pid', 'plc', 'plcs',
    'scada', 'hmi', 'codesys', 'ladder logic', 'structured text', 'function block',
    'iec 61131', 'industrial automation', 'automation', 'automated', 'instrumentation',
    'commissioning', 'simulink', 'state space', 'model predictive', 'servo', 'servos',
    'vfd', 'dcs', 'siemens', 'allen bradley', 'rockwell', 'beckhoff', 'twincat',
    'omron', 'profibus', 'profinet', 'modbus', 'opc ua', 'fieldbus', 'sil',
    'actuator', 'actuators', 'automation engineer', 'c&i',
  ],
  robotics: [
    'robot', 'robots', 'robotic', 'robotics', 'ros', 'ros2', 'slam', 'manipulator',
    'manipulators', 'autonomous', 'autonomy', 'mobile robot', 'computer vision',
    'opencv', 'lidar', 'path planning', 'motion planning', 'moveit', 'gazebo',
    'kinematics', 'mechatronics', 'mechatronic', 'uav', 'drone', 'drones',
    'perception', 'sensor fusion', 'humanoid', 'cobot', 'cobots', 'tactile',
  ],
  embedded: [
    'embedded', 'firmware', 'microcontroller', 'microcontrollers', 'stm32', 'arduino',
    'raspberry pi', 'rtos', 'freertos', 'fpga', 'vhdl', 'verilog', 'uart', 'spi',
    'i2c', 'can bus', 'embedded c', 'c++', 'device driver', 'bare metal',
    'arm cortex', 'real time', 'real-time', 'low level',
  ],
  electrical: [
    'electrical', 'electronics', 'electronic', 'circuit', 'circuits', 'pcb', 'schematic',
    'schematics', 'wiring', 'power electronics', 'analogue', 'analog', 'motor', 'motors',
    'power systems', 'switchgear', 'high voltage', 'low voltage', 'oscilloscope',
    'multimeter', 'continuity', 'soldering', 'hardware', 'altium', 'kicad', 'ltspice',
    'signal processing', 'data acquisition', 'daq', 'measurement', 'measurements',
    'calibration', 'test and measurement', 'validation', 'electrical design',
    'electrical engineer', 'power', 'sensor', 'sensors',
  ],
  mechanical: [
    'mechanical', 'cad', 'solidworks', 'catia', 'creo', 'inventor', 'fea', 'ansys',
    'cfd', 'thermodynamics', 'manufacturing', 'machining', 'gd&t', 'hvac', 'pump',
    'pumps', 'hydraulic', 'hydraulics', 'pneumatic', 'pneumatics', 'structural',
    'materials', 'design engineer', 'product design', 'mechanical design',
    'prototype', 'prototyping', '3d printing', 'additive manufacturing',
  ],
  software: [
    'software', 'developer', 'programming', 'python', 'java', 'javascript', 'typescript',
    'c#', '.net', 'golang', 'rust', 'api', 'apis', 'backend', 'frontend', 'full stack',
    'full-stack', 'web', 'react', 'node', 'sql', 'database', 'algorithms',
    'data structures', 'object oriented', 'object-oriented', 'oop', 'git', 'linux', 'devops', 'cloud',
    'aws', 'azure', 'docker', 'kubernetes', 'microservices', 'unit testing', 'ci/cd',
    'software engineer', 'c++',
  ],
  dataml: [
    'machine learning', 'deep learning', 'neural network', 'neural networks', 'nlp',
    'data science', 'data scientist', 'data analysis', 'pytorch', 'tensorflow',
    'scikit-learn', 'pandas', 'numpy', 'statistics', 'statistical', 'reinforcement learning',
    'artificial intelligence', 'data engineer', 'analytics', 'mlops', 'matlab',
    'python', 'ai',
  ],
  otherEng: [
    'civil', 'structural engineer', 'construction', 'geotechnical', 'chemical engineer',
    'process engineer', 'nuclear', 'petroleum', 'drilling', 'mud pump', 'oil and gas',
    'subsea', 'marine', 'mining', 'piping', 'refinery', 'surveying', 'quantity surveyor',
    'site engineer', 'highways', 'drainage',
  ],
};

const DOMAIN_IDS = Object.keys(DOMAIN_TERMS) as DomainId[];
const LEXICON_SET = new Set<string>(DOMAIN_IDS.flatMap((id) => DOMAIN_TERMS[id]));

// Fields that sit close to each other, so a nearby field gives partial credit.
const AFFINITY: Partial<Record<DomainId, Partial<Record<DomainId, number>>>> = {
  controls: { robotics: 0.6, embedded: 0.5, electrical: 0.6, mechanical: 0.25, software: 0.2 },
  robotics: { controls: 0.6, embedded: 0.5, electrical: 0.35, mechanical: 0.35, software: 0.4, dataml: 0.45 },
  embedded: { controls: 0.5, robotics: 0.5, electrical: 0.6, software: 0.45 },
  electrical: { controls: 0.6, embedded: 0.6, robotics: 0.35, mechanical: 0.2 },
  mechanical: { robotics: 0.35, controls: 0.25, electrical: 0.2, otherEng: 0.3 },
  software: { dataml: 0.55, embedded: 0.45, robotics: 0.4, controls: 0.2 },
  dataml: { software: 0.55, robotics: 0.45 },
};

const TITLE_NOISE = new Set([
  'graduate', 'junior', 'senior', 'sr', 'entry', 'level', 'trainee', 'associate', 'apprentice',
  'apprenticeship', 'intern', 'internship', 'placement', 'early', 'careers', 'career', 'scheme',
  'programme', 'program', 'london', 'uk', 'remote', 'hybrid', 'lead', 'principal', 'staff',
  'the', 'and', 'of', 'for', 'a', 'in', 'at', 'to', 'with', 'new', 'grad', 'fresher',
  'full', 'time', 'part', 'permanent', 'contract', 'job', 'role', 'x', 'm', 'f', 'd',
]);

const ENGINEERISH = /\b(engineer|engineering|developer|programmer|technician|technologist|scientist|researcher|architect|analyst|designer|specialist|consultant)\b/i;

// Jobs whose titles are clearly outside technical fields and that contain no
// technical field terms at all are held far down the ranking.
const NON_TECH_TITLE =
  /\b(chef|culinary|cook|kitchen|waiter|waitress|barista|bartender|hospitality|housekeep|cleaner|driver|courier|warehouse|picker|packer|retail|shop assistant|cashier|sales|recruit|recruiter|nurse|nursing|carer|care assistant|teacher|teaching|tutor|receptionist|admin|administrator|secretary|accountant|bookkeeper|marketing|social media|hr|human resources|barber|beauty|hairdress|estate agent|legal|solicitor|paralegal|extern|customer service|call cent(?:re|er)|beautician|therapist|dentist|pharmacist|florist|baker)\b/i;

const GENERIC_SKILL_TERMS = new Set([
  'control', 'design', 'test', 'testing', 'develop', 'development', 'learning', 'machine', 'can',
  'security', 'cloud', 'engineer', 'engineering', 'engineers', 'graduate', 'degree', 'science',
  'technical', 'technology', 'systems', 'system', 'project', 'projects', 'management',
  'communication', 'teamwork', 'analysis', 'analytical', 'skills', 'knowledge', 'experience',
  'build', 'building', 'research', 'quality', 'safety', 'standards', 'process', 'processes',
  'data', 'software', 'hardware', 'power', 'computer', 'vision', 'deep', 'structures',
  'present', 'review', 'support', 'delivery', 'deliver', 'document', 'documentation',
  'maintain', 'implement', 'optimise', 'optimize', 'deploy', 'debug', 'debugging',
  'extern', 'culinary', 'separate', 'growing', 'amp', 'hiring', 'client', 'customer',
]);

export function isGenericSkillTerm(norm: string): boolean {
  const parts = norm.split(' ');
  if (parts.length > 1 && LEXICON_SET.has(norm)) return false;
  return parts.every((p) => GENERIC_SKILL_TERMS.has(p));
}

function normalise(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9+#&./\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const TERM_REGEX = new Map<string, RegExp>();
function termRegex(term: string): RegExp {
  let re = TERM_REGEX.get(term);
  if (!re) {
    re = new RegExp(`(?<![a-z0-9+#])${escapeRegex(term)}(?![a-z0-9+#])`, 'g');
    TERM_REGEX.set(term, re);
  }
  return re;
}

function countTerm(text: string, term: string): number {
  const m = text.match(termRegex(term));
  return m ? m.length : 0;
}

export type DomainVector = Record<DomainId, number>;

export function emptyVector(): DomainVector {
  return {
    controls: 0, robotics: 0, embedded: 0, electrical: 0,
    mechanical: 0, software: 0, dataml: 0, otherEng: 0,
  };
}

/** Counts specific field terms in a text, damped so repeats do not dominate. */
export function domainVector(text: string): DomainVector {
  const norm = normalise(text);
  const v = emptyVector();
  for (const id of DOMAIN_IDS) {
    let hits = 0;
    const seen = new Set<string>();
    for (const term of DOMAIN_TERMS[id]) {
      const c = countTerm(norm, term);
      if (c > 0) {
        seen.add(term);
        hits += 1 + Math.log(c);
      }
    }
    v[id] = hits;
  }
  return v;
}

function smooth(v: DomainVector): DomainVector {
  const out = emptyVector();
  for (const id of DOMAIN_IDS) {
    let val = v[id];
    const neigh = AFFINITY[id] || {};
    for (const [other, weight] of Object.entries(neigh) as Array<[DomainId, number]>) {
      val += (v[other] || 0) * weight * 0.5;
    }
    out[id] = val;
  }
  return out;
}

function cosine(a: DomainVector, b: DomainVector): number {
  let dot = 0;
  let ma = 0;
  let mb = 0;
  for (const id of DOMAIN_IDS) {
    dot += a[id] * b[id];
    ma += a[id] * a[id];
    mb += b[id] * b[id];
  }
  if (ma === 0 || mb === 0) return 0;
  return dot / (Math.sqrt(ma) * Math.sqrt(mb));
}

function total(v: DomainVector): number {
  return DOMAIN_IDS.reduce((s, id) => s + v[id], 0);
}

function topDomains(v: DomainVector, n = 3): DomainId[] {
  return DOMAIN_IDS.filter((id) => v[id] > 0)
    .sort((a, b) => v[b] - v[a])
    .slice(0, n);
}

function titleTokens(title: string): string[] {
  return normalise(title)
    .split(' ')
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((t) => t && !TITLE_NOISE.has(t));
}

function stem(t: string): string {
  if (t.length <= 4) return t;
  return t.replace(/(ing|ers|er|es|s)$/, '');
}

export interface ProfileSignature {
  vector: DomainVector;
  targetTitles: string[];
}

export function buildProfileSignature(profile: ProfileData, extraTargetTitles: string[] = []): ProfileSignature {
  const fields = [
    profile.educationLevel,
    ...profile.jobTitles,
    ...profile.skills.map((s) => s.name),
    ...profile.keywords,
  ]
    .filter(Boolean)
    .join('\n');

  let vector = domainVector(fields);
  // If the stored fields give a thin signal, use the uploaded CV text as well.
  if (total(vector) < 4 && profile.cvExtractedText) {
    vector = domainVector(`${fields}\n${profile.cvExtractedText}`);
  } else if (profile.cvExtractedText) {
    // Light blend so that a rich CV still strengthens the signature.
    const cvVec = domainVector(profile.cvExtractedText);
    for (const id of DOMAIN_IDS) vector[id] = vector[id] * 0.7 + cvVec[id] * 0.3;
  }
  const targetTitles = [...profile.jobTitles, ...extraTargetTitles].filter(Boolean);
  return { vector, targetTitles };
}

export interface RelevanceResult {
  /** 0 to 1 */
  score: number;
  titleScore: number;
  fieldScore: number;
  reason: string;
  jobFields: DomainId[];
  profileFields: DomainId[];
  nonTechTitle: boolean;
}

export function computeRelevance(
  job: Pick<JobRecord, 'title' | 'description'>,
  signature: ProfileSignature
): RelevanceResult {
  const titleVec = domainVector(job.title);
  const bodyVec = domainVector(job.description.slice(0, 12000));
  const jobVec = emptyVector();
  for (const id of DOMAIN_IDS) jobVec[id] = titleVec[id] * 3 + bodyVec[id];

  const profVec = smooth(signature.vector);
  const jobSmooth = smooth(jobVec);

  // Field overlap
  let fieldScore = cosine(profVec, jobSmooth);
  const jobTotal = total(jobVec);
  // Very little field evidence in the job text means we cannot call it a match.
  const evidence = Math.min(1, jobTotal / 6);
  fieldScore *= 0.4 + 0.6 * evidence;

  // Title overlap
  const titleSmooth = smooth(titleVec);
  let titleField = cosine(profVec, titleSmooth);
  if (total(titleVec) === 0) titleField = 0;
  const engineerish = ENGINEERISH.test(job.title);
  const jobTokens = titleTokens(job.title).map(stem);
  let targetOverlap = 0;
  for (const target of signature.targetTitles) {
    const t = titleTokens(target).map(stem);
    if (t.length === 0 || jobTokens.length === 0) continue;
    const common = t.filter((x) => jobTokens.includes(x)).length;
    const overlap = common / Math.max(1, Math.min(t.length, jobTokens.length));
    targetOverlap = Math.max(targetOverlap, overlap);
  }
  let titleScore = Math.min(1, titleField * 0.85 + targetOverlap * 0.5 + (engineerish ? 0.1 : 0));
  if (!engineerish && titleField === 0 && targetOverlap === 0) titleScore = 0;

  const nonTechTitle = NON_TECH_TITLE.test(job.title) && !engineerish;
  let score = 0.55 * titleScore + 0.45 * fieldScore;
  if (nonTechTitle && total(titleVec) === 0) score *= 0.25;

  score = Math.max(0, Math.min(1, score));

  const jobFields = topDomains(jobVec);
  const profileFields = topDomains(signature.vector);
  const jobNames = jobFields.map((d) => DOMAIN_LABELS[d]);
  let reason: string;
  if (nonTechTitle && jobTotal === 0) {
    reason = 'Role is outside technical and engineering fields';
  } else if (jobFields.length === 0) {
    reason = 'No clear technical field found in the title or description';
  } else if (score >= 0.6) {
    reason = `Strong field match: ${jobNames.join(', ')}`;
  } else if (score >= 0.3) {
    reason = `Partial field match: ${jobNames.join(', ')}`;
  } else {
    reason = `Weak field match: job is mainly ${jobNames.join(', ')}`;
  }

  return { score, titleScore, fieldScore, reason, jobFields, profileFields, nonTechTitle };
}

/** True when the whole term is a specific technical term or tool (not a generic word). */
export function isSpecificTechnicalTerm(norm: string): boolean {
  if (!norm.includes(' ') && GENERIC_SKILL_TERMS.has(norm)) return false;
  return LEXICON_SET.has(norm);
}
