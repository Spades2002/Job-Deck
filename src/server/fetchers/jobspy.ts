import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  type AdapterContext,
  type AdapterResult,
  type FetchedAdapterJob,
  sanitizeHttpUrl,
  splitLocationsForCountry,
  splitSearchKeywords,
  targetCountries,
  toIsoDateString,
} from './types';

let lastJobSpyRunMs = 0;

function resolvePythonExecutable(): string | null {
  const candidates = [
    process.env.JOBSPY_PYTHON?.trim(),
    '/opt/jobspy-venv/bin/python',
    '/opt/jobspy-venv/bin/python3',
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function runPythonJobSpy(
  pythonBin: string,
  payload: Record<string, unknown>,
  timeoutMs = 90000
): Promise<{ jobs: Array<Record<string, unknown>>; error?: string }> {
  return new Promise((resolve, reject) => {
    const scriptPath = path.resolve(process.cwd(), 'scripts/jobspy_runner.py');
    if (!fs.existsSync(scriptPath)) {
      reject(new Error('scripts/jobspy_runner.py not found'));
      return;
    }

    const child = spawn(pythonBin, [scriptPath], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error(`JobSpy timed out after ${Math.round(timeoutMs / 1000)}s`));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      const trimmed = stdout.trim();
      if (!trimmed) {
        reject(new Error(stderr.trim() || `JobSpy exited with code ${code}`));
        return;
      }
      try {
        const parsed = JSON.parse(trimmed) as { jobs?: Array<Record<string, unknown>>; error?: string };
        resolve({ jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [], error: parsed.error });
      } catch {
        reject(new Error(`Invalid JSON from JobSpy: ${trimmed.slice(0, 200)}`));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function fetchFromJobSpy(ctx: AdapterContext): Promise<AdapterResult> {
  const cfg = ctx.settings.fetchSettings?.jobspy;
  if (!cfg || !cfg.enabled) {
    return {
      source: 'jobspy',
      status: 'disabled',
      jobs: [],
      message: 'JobSpy optional scraper is OFF in Settings',
    };
  }

  const pythonBin = resolvePythonExecutable();
  if (!pythonBin) {
    return {
      source: 'jobspy',
      status: 'warning',
      jobs: [],
      message: 'Python JobSpy venv (/opt/jobspy-venv) is only installed in the Docker image.',
    };
  }

  const minDelayMs = Math.max(30, cfg.delaySecondsBetweenRuns || 180) * 1000;
  const elapsed = Date.now() - lastJobSpyRunMs;
  if (lastJobSpyRunMs > 0 && elapsed < minDelayMs) {
    const waitSec = Math.ceil((minDelayMs - elapsed) / 1000);
    return {
      source: 'jobspy',
      status: 'warning',
      jobs: [],
      message: `JobSpy cooldown active (${waitSec}s remaining between runs to avoid blocks)`,
    };
  }
  lastJobSpyRunMs = Date.now();

  const sites = cfg.sites.length > 0 ? cfg.sites : ['indeed'];
  const countries = targetCountries(ctx.search.country);
  const kw = splitSearchKeywords(ctx.search.keywords)[0] || ctx.search.keywords.trim();
  if (!kw) {
    return { source: 'jobspy', status: 'warning', jobs: [], message: 'No keywords configured' };
  }

  const collected: FetchedAdapterJob[] = [];
  const errors: string[] = [];

  for (const market of countries) {
    const loc = splitLocationsForCountry(ctx.search.locationText, market)[0];
    const countryIndeed = market === 'UK' ? 'United Kingdom' : 'India';
    const hoursOld = Math.min(720, Math.max(24, (ctx.search.maxAgeDays || 3) * 24, cfg.hoursOld || 72));

    try {
      const res = await runPythonJobSpy(pythonBin, {
        site_names: sites,
        search_term: kw,
        location: loc,
        country_indeed: countryIndeed,
        results_wanted: Math.min(25, Math.max(1, cfg.resultsWanted || 8)),
        hours_old: hoursOld,
      });

      if (res.error) {
        errors.push(`${countryIndeed}: ${res.error}`);
      }

      for (const row of res.jobs) {
        const url = sanitizeHttpUrl(row.job_url || row.job_url_direct);
        const title = String(row.title || '').trim();
        const company = String(row.company || '').trim() || 'Unknown Employer';
        const location = String(row.location || loc).trim();
        const description = String(row.description || '').trim();
        if (!title || !url) continue;

        const minAmt = typeof row.min_amount === 'number' ? row.min_amount : null;
        const maxAmt = typeof row.max_amount === 'number' ? row.max_amount : null;
        const curr = String(row.currency || (market === 'India' ? 'INR' : 'GBP'));
        let salaryRaw = '';
        if (minAmt != null && maxAmt != null) {
          salaryRaw = `${curr} ${Math.round(minAmt).toLocaleString()} - ${Math.round(maxAmt).toLocaleString()}`;
        } else if (minAmt != null || maxAmt != null) {
          salaryRaw = `${curr} ${Math.round((minAmt ?? maxAmt)!).toLocaleString()}`;
        }

        const siteVal = String(row.site || 'JobSpy');
        const sourceLabel = `JobSpy (${siteVal.charAt(0).toUpperCase()}${siteVal.slice(1)})`;

        collected.push({
          id: `jobspy-${siteVal}-${String(row.id || url)}`,
          title,
          company,
          location,
          country: market,
          url,
          description: description || `${title} at ${company} (${location})`,
          salaryRaw,
          salaryMin: minAmt,
          salaryMax: maxAmt,
          salaryCurrency: market === 'India' ? 'INR' : 'GBP',
          postedDate: toIsoDateString(row.date_posted),
          sourceName: sourceLabel,
        });
      }
    } catch (err) {
      errors.push(`${countryIndeed}: ${err instanceof Error ? err.message : 'JobSpy failed'}`);
    }
  }

  return {
    source: 'jobspy',
    status: errors.length > 0 && collected.length === 0 ? 'error' : errors.length > 0 ? 'warning' : 'ok',
    jobs: collected,
    message:
      errors.length > 0
        ? `${collected.length} fetched (${errors[0]})`
        : `${collected.length} job(s) fetched via JobSpy`,
  };
}
