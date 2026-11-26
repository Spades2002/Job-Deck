# JobDeck

A private, self-hosted job finder for the UK and India. JobDeck searches several job boards at once, scores every advert against your CV with transparent rules, checks UK visa sponsorship, and can optionally ask a free local AI (Ollama) for a second opinion. It runs on your own computer in Docker. Nothing is sent to a cloud AI service, and no AI API key is ever needed.

> JobDeck is a personal tool, not a hosted service. It has a single user and one password. Do not expose it to the public internet.

## Contents

1. [What it does](#what-it-does)
2. [How it works](#how-it-works)
3. [Requirements](#requirements)
4. [Quick start](#quick-start)
5. [Getting the free API keys](#getting-the-free-api-keys)
6. [First-time setup inside the app](#first-time-setup-inside-the-app)
7. [Using JobDeck](#using-jobdeck)
8. [How scoring works](#how-scoring-works)
9. [Visa sponsorship](#visa-sponsorship)
10. [Local AI with Ollama](#local-ai-with-ollama)
11. [Job sources in detail](#job-sources-in-detail)
12. [Human verification and the browser](#human-verification-and-the-browser)
13. [Configuration reference](#configuration-reference)
14. [Project layout](#project-layout)
15. [Development without Docker](#development-without-docker)
16. [Backups, updates and uninstalling](#backups-updates-and-uninstalling)
17. [Troubleshooting](#troubleshooting)
18. [Privacy and security](#privacy-and-security)
19. [Licence](#licence)

## What it does

- Searches Adzuna, Reed, Jooble, company job boards (Greenhouse, Lever and Ashby), Gradcracker, BrightNetwork and, optionally, LinkedIn, Indeed and Glassdoor through JobSpy.
- Lets you pick the country (UK, India or both), the cities, a map radius, the work arrangement (remote, hybrid, on-site) and how many pages to fetch.
- Understands plain-English priorities such as "visa sponsorship" or "requires 0 work experience" and turns them into strict filters.
- Reads your PDF or DOCX CV and builds a profile of skills, qualifications and keywords.
- Scores every job from 0 to 100 with a written breakdown, so you can see exactly why a job ranks where it does.
- Checks UK employers against the Home Office Register of Licensed Sponsors, using the register you upload.
- Tracks applications on a board (Discovered, Saved, Applied, Interview, Offer, Rejected, Dismissed).
- Optionally scores and summarises jobs with a local AI model after every search.
- Drafts cover letters from an editable template filled with your matched skills.

## How it works

Everything runs in two containers started by Docker Compose:

| Container | Purpose |
| --- | --- |
| `app` | The JobDeck web app and API on port 3010, plus Chromium and a small remote-desktop viewer for human checks |
| `db` | PostgreSQL 16, storing your profile, jobs, settings, sponsor register and AI results |

The app is built with React, TypeScript, Vite and Tailwind on the front end, and Express on the back end. Scoring is deterministic TypeScript code that runs the same way every time. The optional AI step talks to Ollama on your own machine.

Only `127.0.0.1:3010` is published to your computer. The database port and the remote-desktop ports are not exposed.

## Requirements

- A computer running Windows 10 or 11, macOS or Linux.
- **Docker Desktop** (Windows or macOS) or Docker Engine with the Compose plugin (Linux), installed and running.
- About 3 GB of free disk space for the images, and more if you add Ollama models (see below).
- Optional: free API keys for Adzuna, Reed and Jooble.
- Optional: [Ollama](https://ollama.com) for local AI. A laptop with 16 GB of RAM can run small models comfortably.

## Quick start

1. **Get the code.**

   ```bash
   git clone https://github.com/Spades2002/Job-Deck.git jobdeck
   cd jobdeck
   ```

2. **Create your settings file.**

   Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   macOS or Linux:

   ```bash
   cp .env.example .env
   ```

3. **Edit `.env`.** Open it in any text editor and set `APP_PASSWORD` to a strong, unique password. Paste any API keys you already have (see the next section); you can leave them blank and add them later.

   ```env
   DATABASE_URL=postgres://jobdeck:jobdeck_local_pg@db:5432/jobdeck
   APP_PASSWORD=choose-a-long-unique-password
   BROWSER_ENABLED=true
   ADZUNA_APP_ID=
   ADZUNA_APP_KEY=
   REED_API_KEY=
   JOOBLE_API_KEY=
   ```

4. **Build and start.** The first build takes several minutes because it installs Chromium and the JobSpy library.

   ```bash
   docker compose up -d --build
   ```

5. **Open the app** at [http://localhost:3010](http://localhost:3010) and sign in with your password. The database tables are created automatically on first start.

Useful commands:

```bash
docker compose logs -f app      # watch the app logs
docker compose down             # stop (your data is kept)
docker compose up -d --build    # rebuild after you change code or .env
```

After editing `.env` you must run `docker compose up -d --build` again so the containers pick up the new values.

## Getting the free API keys

All three services have a free tier at the time of writing. Limits and sign-up steps can change, so check each site for current terms. Every key is optional: a source without a key is simply switched off, and the rest keep working.

Put each value in your `.env` file, then rebuild with `docker compose up -d --build`. Never paste keys into the app, into issues, or into a commit.

### Adzuna (UK and India)

1. Go to [developer.adzuna.com](https://developer.adzuna.com/) and register for an account.
2. Open your dashboard. You are given an **Application ID** and an **Application Key**.
3. Set `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` in `.env`.

### Reed (UK only)

1. Go to [reed.co.uk/developers/jobseeker](https://www.reed.co.uk/developers/jobseeker) and register for the Jobseeker API.
2. Reed gives you an API key, shown on the page after sign-up and sent by email.
3. Set `REED_API_KEY` in `.env`.

### Jooble (UK and India)

1. Go to [jooble.org/api/about](https://jooble.org/api/about) and fill in the request form for an API key.
2. The key is sent to the email address you provide, which can take a short while.
3. Set `JOOBLE_API_KEY` in `.env`.

### No key needed

Company ATS boards (Greenhouse, Lever and Ashby), Gradcracker, BrightNetwork and JobSpy need no API key. See [Job sources in detail](#job-sources-in-detail).

## First-time setup inside the app

Work through these once, in this order.

1. **Profile and CV.** Open **Profile & CV**, upload your CV as PDF or DOCX, and check the extracted skills, qualifications, job titles and keywords. Add your name, email, phone, nationality and locations. Nationality matters: it decides whether each country needs visa sponsorship for you.
2. **Sponsor register (UK).** Open **Sponsor Register** and upload the official CSV. On GOV.UK, search for "Register of licensed sponsors: workers" and download the CSV. JobDeck reads it in your browser and stores it in your own database. Without it, sponsorship checks show "Register not uploaded".
3. **Settings.** Check the cities, the score threshold for Top Matches, the schedule, and the optional JobSpy and Local AI sections.
4. **Job Search.** Choose countries, search terms and cities, then press **Save and search now**.

## Using JobDeck

| Page | What it is for |
| --- | --- |
| **Dashboard** | Every stored job with filters for market, level, status and "Meets my priorities" |
| **Top Matches** | Jobs from your latest search that score at or above your threshold, best first, with a written breakdown |
| **Saved** | Top Matches from earlier runs. After each new search the previous results move here, so Top Matches always shows the latest run |
| **Job Search** | The search wizard plus a collapsible source run log |
| **Tracker** | A board for applications you are pursuing |
| **Sponsor Register** | Upload and search the Home Office sponsor list |
| **Profile & CV** | Your details, CV, skills and cover letter template |
| **Settings** | Cities, scoring weights, schedule, company boards, JobSpy and Local AI |

### The search wizard

- **Countries:** UK, India, or both. Only the countries you tick are searched and shown.
- **Search terms:** job titles or keywords, for example `Graduate Engineer`.
- **Area:** choose cities from region-grouped drop-downs, or drop a pin on the map and set a radius in miles.
- **Work arrangement:** remote, hybrid, on-site.
- **Depth:** Fast (1 page per term and source), Balanced (2), Detailed (3) or Custom (1 to 5).
- **Strictness:** how closely a job's location must match your choices.
- **What should JobDeck prioritise?** Plain-English rules, described below.
- **Sources, maximum jobs and maximum age:** which sources to use, how many jobs to keep per run, and how old an advert may be.

### Priority rules in plain English

The prioritise box is taken seriously. JobDeck reads it and turns phrases into hard filters, applied when jobs are fetched, on the Dashboard and in Top Matches:

- **Visa sponsorship (UK):** jobs are kept only if the advert does not refuse sponsorship and the employer is on the licensed sponsor register (or the advert says it sponsors).
- **"0 work experience", "fresher", "no experience":** only roles that ask for no experience.
- **"Graduate" or "entry level":** roles asking for at most one year.
- **"Up to N years" or "N-M years":** roles within that limit.
- **"No senior roles":** removes senior, lead and principal titles.

Other words, such as "remote", "hybrid", "salary" or "sponsor", add a small score bonus rather than filtering.

### What happens at the end of every search

1. Jobs are fetched, filtered against your plan and de-duplicated across sources.
2. If Local AI is switched on, the best new jobs are scored by the AI one at a time. The run is only marked finished after this step completes.
3. Jobs from earlier runs that you have not acted on move to **Saved**. Jobs you have tracked stay where they are.

## How scoring works

Every job gets a score out of 100 from a fixed set of weighted rules. Open any job to see the breakdown.

| Component | Default weight | What it measures |
| --- | --- | --- |
| Role relevance | 30 | How closely the title and advert match your target roles and field |
| Skills | 28 | Overlap between your CV skills and the advert |
| Text similarity | 10 | Wider keyword similarity between your CV and the advert |
| Level | 12 | Entry-level wording is rewarded; senior titles and years of experience are penalised |
| Location | 15 | Preferred cities, your profile location or remote work |
| Manual bonus | 5 | A nudge you can give a job yourself |

On top of the base score:

- **Priority bonus:** up to 8 extra points for cues from your prioritise box.
- **Sponsorship:** reduced if the advert refuses sponsorship and you need it.
- **Wrong-field caps:** a job whose relevance is very low is capped, whatever else it matches.
- **AI share:** when Local AI is on, the model's fit score counts for a chosen percentage of the final score (default 50).

The weights can be changed in **Settings**. Nothing in the base score uses AI, so results are repeatable.

## Visa sponsorship

JobDeck looks at the nationality on your profile and decides, country by country, whether you would need sponsorship. If you do:

- The advert wording is scanned for statements such as "we do not sponsor" or "right to work required".
- UK employers are matched against the Home Office register you uploaded, using fuzzy name matching with statuses of Licensed sponsor, Unsure, Not found or Register not uploaded.
- Salary is compared with going rates where the data is available.

This is a screening aid only. Always confirm sponsorship with the employer and the official GOV.UK guidance.

## Local AI with Ollama

Ollama runs open language models on your own computer, with no account, no API key and no cost. JobDeck uses it for three things: a short summary of each advert, a list of what the company offers and asks for, and a 0 to 100 fit score with a one-sentence reason. The AI never replaces the rules; its fit score is blended in at the share you choose.

### 1. Install Ollama

1. Download the installer from [ollama.com/download](https://ollama.com/download) and run it.
2. On Windows, the default install location is on your C: drive. If space is tight, you can install elsewhere by running the installer from a terminal with the install directory option, for example `OllamaSetup.exe /DIR="F:\Ollama"`.
3. Confirm it works:

   ```bash
   ollama --version
   ```

### 2. Choose where models are stored (optional)

Models are large (2 to 6 GB each). To keep them off your system drive, set the `OLLAMA_MODELS` environment variable, then restart Ollama.

Windows PowerShell:

```powershell
setx OLLAMA_MODELS "F:\Ollama\models"
```

Close and reopen the terminal, and quit Ollama from the system tray before starting it again so it reads the new value. On macOS and Linux, set `OLLAMA_MODELS` in your shell profile or service file.

### 3. Download a model

```bash
ollama pull llama3.2:3b
```

| Model | Download size | Good for |
| --- | --- | --- |
| `llama3.2:3b` | about 2 GB | Laptops with 6 GB graphics memory or 8 GB of RAM; fast, with modest quality |
| `qwen3:8b` | about 5 GB | Better answers if you have 8 GB or more of graphics memory, or plenty of RAM and patience |

Check what is installed with `ollama list`. Bigger models give better judgement but take longer per job, and everything runs one job at a time.

### 4. Let Docker reach Ollama

JobDeck runs inside Docker, and Ollama runs on your computer, so the container reaches it at `http://host.docker.internal:11434`. This works out of the box on Docker Desktop, and the included `docker-compose.yml` adds the same name for Linux.

By default Ollama only listens on the local machine. If JobDeck cannot connect, make Ollama listen on all interfaces:

```powershell
setx OLLAMA_HOST "0.0.0.0"
```

Then quit and restart Ollama. On Linux, set `OLLAMA_HOST=0.0.0.0` in the Ollama service environment. If you do this, make sure your firewall does not expose port 11434 to other devices.

### 5. Switch it on in JobDeck

1. Open **Settings** and find **Local AI (Ollama)**.
2. Tick **Use local AI**.
3. Address: `http://host.docker.internal:11434`. Model: the name you pulled, for example `llama3.2:3b`.
4. Press **Test connection**. A green message with a sample reply means it works.
5. Optionally set **AI share of the final score (%)** and **Most jobs to score per run**.
6. Press **Save Settings**. The tick has no effect until you save.

### What to expect

- Each job takes roughly 5 to 10 seconds on a laptop with a 3B model; the first call is slower while the model loads.
- At the end of a search, JobDeck scores only the most promising new jobs, up to your limit. If Ollama fails three times in a row, scoring stops with a note and the run still finishes.
- In **Top Matches**, press **Analyse with AI** on any job for a fuller summary, with offers, requirements and gaps.
- Small models can be inconsistent. If scores look odd, lower the AI share to 20 or 30 per cent.
- Everything stays on your computer. Job text is sent only to your own Ollama server.

## Job sources in detail

| Source | Markets | Key needed | Notes |
| --- | --- | --- | --- |
| Adzuna | UK, India | Yes (free) | Reliable API with salary data |
| Reed | UK | Yes (free) | Reliable API |
| Jooble | UK, India | Yes (free) | Aggregator API |
| Company ATS boards | Any | No | Reads public Greenhouse, Lever and Ashby boards you list |
| Gradcracker | UK | No | Graduate engineering roles, read with the built-in browser |
| BrightNetwork | UK | No | Graduate schemes, read with the built-in browser |
| JobSpy | UK, India | No | LinkedIn, Indeed and Glassdoor; off by default and unofficial |

### Company ATS boards

In **Settings**, add the board name for an employer, which is the last part of its job board URL. For `boards.greenhouse.io/acme` or `jobs.lever.co/acme` or `jobs.ashbyhq.com/acme`, the name is `acme`. Open the URL yourself first to confirm it shows a job list. Boards are read directly, then filtered with your search plan. Many large employers use other systems that JobDeck cannot read.

### Gradcracker and BrightNetwork

These use the built-in Chromium browser. JobDeck checks `robots.txt`, waits between requests, and pauses with a **Solve** card if a site asks for a human check. Only genuine job cards are kept; filter and category links are ignored.

### JobSpy (LinkedIn, Indeed, Glassdoor)

This uses the open-source [python-jobspy](https://github.com/speedyapply/JobSpy) library, installed inside the Docker image. Enable it under **Settings > Optional JobSpy Adapter**. These sites block automated access and their terms forbid it, so results can be partial or fail. To keep it working:

- Keep results per site low (8 is a sensible start).
- Keep the cooldown between runs at 180 seconds or more.
- Expect Indeed to be the most reliable and Glassdoor the least.
- Run it from your home internet connection, not from a cloud server.

Use it at your own risk and respect each site's terms.

### Schedule

Searches can run automatically on a timer (default every 6 hours) from **Settings**. Scheduled runs skip sites that need a human check.

## Human verification and the browser

When you add a job by URL, or when a board shows a human check, JobDeck opens the page in a persistent Chromium inside the container.

1. If a check appears, JobDeck shows **"This site wants a human check"**.
2. Press **Solve** to open the live viewer in a new tab. It is protected by your login and a single-use token.
3. Complete the check yourself, then return and press **"I've solved it, continue"**.
4. Sessions expire after 10 minutes of inactivity, and only one runs at a time.

Cookies are stored in the Docker volume `jobdeck_browser_profile`; clear them from **Settings > Reset browser profile**. Set `BROWSER_ENABLED=false` to turn the browser off. You can still paste a job description directly in **Add Job**. Plain server-side fetches block private networks, localhost and cloud metadata addresses.

## Configuration reference

### Environment variables (`.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Compose `db` service | PostgreSQL connection string. If unset, JobDeck runs in a temporary in-memory demo mode |
| `APP_PASSWORD` | empty | Password for every page and API route. Always set one |
| `BROWSER_ENABLED` | `true` | Enables Chromium and the verification viewer |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | empty | Adzuna credentials |
| `REED_API_KEY` | empty | Reed key |
| `JOOBLE_API_KEY` | empty | Jooble key |
| `POSTGRES_PASSWORD` | `jobdeck_local_pg` | Database password used by Compose. Change before first start, and update `DATABASE_URL` to match |

Container-level values such as `PORT`, `DISPLAY`, `CHROMIUM_PROFILE_DIR` and `JOBSPY_PYTHON` are set in the `Dockerfile` and `docker-compose.yml`.

### Settings stored in the app

Search plan, cities, scoring weights, score threshold, schedule, company boards, JobSpy options and Local AI options are stored in PostgreSQL as JSON, so adding new options needs no manual migration.

## Project layout

```
src/
  components/     Layout, search wizard, map and shared UI
  pages/          Dashboard, Top Matches, Job Search, Tracker, Sponsor Register, Profile, Settings
  shared/         Code used by both server and browser
    analysis.ts     Scoring, CV parsing, sponsorship wording, cover letters
    requirements.ts Plain-English priority rules turned into filters
    searchPlan.ts   Search plan to searches, and job filtering
    cities.ts       Offline gazetteer of UK and Indian cities
  server/
    app.ts          API routes
    db.ts           Schema, migrations and row mapping
    fetchers/       One adapter per source, plus the run orchestrator
    llm.ts          Ollama client
    aiAnalysis.ts   AI summaries and fit scores
    browser.ts      Chromium and verification sessions
docker/           Supervisor configuration for the app container
scripts/          JobSpy runner (Python)
server.ts         Server entry point
```

## Development without Docker

You need Node.js 22 or later and, for full features, a PostgreSQL database.

```bash
npm ci
cp .env.example .env     # set DATABASE_URL to your own database, or leave it unset for demo mode
npm run dev              # http://localhost:3010
npm run lint             # type check
npm run build            # production build into dist/
```

Without `DATABASE_URL`, JobDeck starts in demo mode with sample data that is lost on restart. The browser verification and JobSpy features need Chromium and Python, which the Docker image provides.

## Backups, updates and uninstalling

**Back up your data** (profile, jobs, sponsor register):

```bash
docker compose exec db pg_dump -U jobdeck jobdeck > jobdeck-backup.sql
```

Restore with `docker compose exec -T db psql -U jobdeck jobdeck < jobdeck-backup.sql`.

**Update:** pull the latest code, then run `docker compose up -d --build`. Your data lives in Docker volumes and survives rebuilds.

**Uninstall and delete everything:** `docker compose down -v` removes the containers and both volumes, including your database and browser cookies. This cannot be undone.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| Page will not load | Run `docker compose ps` and `docker compose logs -f app`. Wait for the `app` container to show healthy |
| Build fails with "is not exported" or similar | Your files are out of sync. Pull the latest code, then rebuild |
| A source says "disabled" | Its API key is missing or blank in `.env`; rebuild after adding it |
| Reed or Adzuna returns nothing | Check the key, and check that your search terms and age limit are not too strict |
| Local AI test fails | Confirm Ollama is running (`ollama list`), the model name matches exactly, and the address is `http://host.docker.internal:11434`. Try `OLLAMA_HOST=0.0.0.0` and restart Ollama |
| AI scoring is slow | Use a smaller model, or lower **Most jobs to score per run** |
| JobSpy returns little or fails | LinkedIn and Glassdoor block scraping; lower the volume, untick Glassdoor, or rely on other sources |
| Jobs from the wrong country appear | Make sure only the countries you want are ticked in the wizard; older stored jobs remain until the Top Matches country filter hides them |
| Human check never completes | Retry from **Job Search**, or paste the job description by hand |
| Forgot the password | Change `APP_PASSWORD` in `.env` and rebuild |
| Ollama downloads keep failing | Check your connection, try a different network or DNS, and exclude the Ollama folder from antivirus scanning |

## Privacy and security

- Your CV, profile and jobs are stored only in your local database.
- No data is sent to cloud AI services. The optional AI step uses your own Ollama server.
- Job board requests go directly from your computer to those sites.
- Set a strong `APP_PASSWORD`, and never commit `.env`. The repository's `.gitignore` excludes it.
- The app is bound to `127.0.0.1`. If you put it behind a reverse proxy to reach it remotely, add HTTPS and a strong password.
- Scraping can breach a website's terms. JobDeck respects `robots.txt` for its browser sources and keeps volumes low, but you are responsible for how you use it.

## Licence

Released under the MIT Licence. See [LICENSE](LICENSE).
