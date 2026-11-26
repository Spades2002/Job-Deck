import React, { useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, CV_DOWNLOAD_URL } from '../lib/api';
import { formatDateDDMMYYYY, sponsorshipNeededFor } from '../shared/analysis';
import { DEFAULT_COVER_LETTER_TEMPLATE } from '../shared/defaults';
import type { ProfileData, SkillCategory, SkillItem } from '../shared/types';

interface ProfilePageProps {
  profile: ProfileData;
  onProfileSaved: (profile: ProfileData) => void;
}

const SKILL_CATEGORIES: SkillCategory[] = [
  'Tools & technical skills',
  'Qualifications',
  'Verbs & soft skills',
  'Other',
];

export function ProfilePage({ profile, onProfileSaved }: ProfilePageProps) {
  const [draft, setDraft] = useState<ProfileData>(profile);
  const [saving, setSaving] = useState(false);
  const [uploadingCv, setUploadingCv] = useState(false);
  const [showExtractedText, setShowExtractedText] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');

  // Add skill / keyword / job title inputs
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillCat, setNewSkillCat] = useState<SkillCategory>('Tools & technical skills');
  const [newKeyword, setNewKeyword] = useState('');
  const [newJobTitle, setNewJobTitle] = useState('');

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setSavedMsg('');
    setSaving(true);
    try {
      const res = await api.saveProfile(draft);
      setDraft(res.profile);
      onProfileSaved(res.profile);
      setSavedMsg('Profile saved.');
      setTimeout(() => setSavedMsg(''), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleCvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSavedMsg('');

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx')) {
      setError('Please upload a PDF (.pdf) or Word (.docx) CV file.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('CV file must be smaller than 10 MB.');
      e.target.value = '';
      return;
    }

    setUploadingCv(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('Failed to read CV file.'));
        };
        reader.onerror = () => reject(new Error('Failed to read CV file.'));
        reader.readAsDataURL(file);
      });

      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const res = await api.uploadCvFile({
        filename: file.name,
        mimeType: file.type,
        dataBase64: base64,
      });
      setDraft(res.profile);
      onProfileSaved(res.profile);
      setSavedMsg(`Uploaded "${file.name}" and extracted profile fields.`);
      setTimeout(() => setSavedMsg(''), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload CV');
    } finally {
      setUploadingCv(false);
      e.target.value = '';
    }
  };

  const addSkill = () => {
    const name = newSkillName.trim();
    if (!name) return;
    const exists = draft.skills.some((s) => s.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      setNewSkillName('');
      return;
    }
    const item: SkillItem = {
      id: `sk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      category: newSkillCat,
    };
    setDraft((p) => ({ ...p, skills: [...p.skills, item] }));
    setNewSkillName('');
  };

  const addKeyword = () => {
    const kw = newKeyword.trim();
    if (!kw) return;
    if (!draft.keywords.some((k) => k.toLowerCase() === kw.toLowerCase())) {
      setDraft((p) => ({ ...p, keywords: [...p.keywords, kw] }));
    }
    setNewKeyword('');
  };

  const addJobTitle = () => {
    const jt = newJobTitle.trim();
    if (!jt) return;
    if (!draft.jobTitles.some((t) => t.toLowerCase() === jt.toLowerCase())) {
      setDraft((p) => ({ ...p, jobTitles: [...p.jobTitles, jt] }));
    }
    setNewJobTitle('');
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">Profile & Uploaded CV</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Upload your PDF or DOCX CV once. Your original file is kept unchanged for every application; extracted skills and keywords power deterministic scoring and ATS gap reports.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {savedMsg && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {savedMsg}
            </span>
          )}
          <button
            type="submit"
            disabled={saving || uploadingCv}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Profile'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Uploaded CV File Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <h3 className="font-display text-base font-semibold">
                Original CV File (PDF or DOCX)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stored byte-for-byte without modification. Uploading a new file replaces the stored CV and re-runs text extraction.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {draft.cvFile && (
              <a
                href={CV_DOWNLOAD_URL}
                download={draft.cvFile.filename}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Original CV</span>
              </a>
            )}
            <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>
                {uploadingCv
                  ? 'Uploading & Extracting...'
                  : draft.cvFile
                  ? 'Replace CV (PDF / DOCX)'
                  : 'Upload CV (PDF / DOCX)'}
              </span>
              <input
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                disabled={uploadingCv}
                onChange={handleCvUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {draft.cvFile ? (
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-medium text-slate-900 dark:text-slate-100">
                {draft.cvFile.filename}
              </div>
              <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {Math.max(1, Math.round(draft.cvFile.sizeBytes / 1024))} KB ·{' '}
                {draft.cvFile.mimeType.includes('pdf') ? 'PDF' : 'DOCX'}
                {draft.cvFile.uploadedAt
                  ? ` · Uploaded ${formatDateDDMMYYYY(draft.cvFile.uploadedAt)}`
                  : ''}
              </div>
            </div>

            {draft.cvExtractedText && (
              <button
                type="button"
                onClick={() => setShowExtractedText((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
              >
                {showExtractedText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showExtractedText ? 'Hide Extracted Text' : 'Inspect Extracted Text'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-5 text-xs text-slate-500 dark:text-slate-400">
            No CV file uploaded yet. Upload your PDF or DOCX above to extract skills, job titles, education level, and keywords automatically.
          </div>
        )}

        {showExtractedText && draft.cvExtractedText && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Read-only Plain Text Extracted from Uploaded CV (used for achievement line matching)
            </div>
            <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap text-xs font-mono p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
              {draft.cvExtractedText}
            </pre>
          </div>
        )}
      </div>

      {/* Contact, Locations & Education Level */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h3 className="font-display text-base font-semibold">Contact, Location & Education Summary</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { label: 'Full Name (used by {{fullName}})', key: 'fullName' as const, placeholder: 'Alex Example' },
            { label: 'Email', key: 'email' as const, placeholder: 'alex@example.com' },
            { label: 'Phone', key: 'phone' as const, placeholder: '+44 7700 900123' },
            { label: 'UK Location', key: 'locationUk' as const, placeholder: 'London, United Kingdom' },
            { label: 'India Location', key: 'locationIndia' as const, placeholder: 'Bengaluru, India' },
            { label: 'Nationality', key: 'nationality' as const, placeholder: 'Indian' },
            { label: 'LinkedIn URL', key: 'linkedinUrl' as const, placeholder: 'https://linkedin.com/in/...' },
            { label: 'GitHub URL', key: 'githubUrl' as const, placeholder: 'https://github.com/...' },
            { label: 'Portfolio URL', key: 'portfolioUrl' as const, placeholder: 'https://...' },
          ].map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {field.label}
              </label>
              <input
                type="text"
                value={draft[field.key]}
                onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                placeholder={field.placeholder}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          ))}

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Extracted Education Level
            </label>
            <input
              type="text"
              value={draft.educationLevel}
              onChange={(e) => setDraft({ ...draft, educationLevel: e.target.value })}
              placeholder="e.g. MSc in Robotics and Artificial Intelligence"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      {/* Extracted Skills & Extracted Keywords / Job Titles */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold">
              Extracted Skills ({draft.skills.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Correct, add, or remove extracted skills for scoring and ATS checks. Edits update only your stored profile, never your uploaded CV file.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newSkillName}
              onChange={(e) => setNewSkillName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSkill();
                }
              }}
              placeholder="Add missing skill (e.g. ROS 2, Python, Docker)"
              className="flex-1 min-w-[180px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={newSkillCat}
              onChange={(e) => setNewSkillCat(e.target.value as SkillCategory)}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {SKILL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addSkill}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
            >
              <Plus className="w-4 h-4" />
              <span>Add</span>
            </button>
          </div>

          {draft.skills.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-[380px] overflow-y-auto">
              {draft.skills.map((sk) => (
                <div key={sk.id} className="px-3 py-2 flex items-center justify-between gap-2 text-sm">
                  <input
                    type="text"
                    value={sk.name}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        skills: p.skills.map((x) =>
                          x.id === sk.id ? { ...x, name: e.target.value } : x
                        ),
                      }))
                    }
                    className="flex-1 min-w-0 bg-transparent focus:outline-none font-medium"
                  />
                  <select
                    value={sk.category}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        skills: p.skills.map((x) =>
                          x.id === sk.id ? { ...x, category: e.target.value as SkillCategory } : x
                        ),
                      }))
                    }
                    className="text-xs px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {SKILL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({ ...p, skills: p.skills.filter((x) => x.id !== sk.id) }))
                    }
                    className="p-1 text-slate-400 hover:text-red-600"
                    aria-label={`Remove ${sk.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Extracted Keywords & Job Titles */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold">
                Extracted Keywords ({draft.keywords.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Additional domain terms extracted from your CV text. Add missing terms or remove noise.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addKeyword();
                  }
                }}
                placeholder="Add keyword (e.g. sensor fusion, pid)"
                className="flex-1 min-w-0 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={addKeyword}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {draft.keywords.length > 0 && (
              <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto pt-1">
                {draft.keywords.map((kw, idx) => (
                  <span
                    key={`${kw}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          keywords: p.keywords.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-slate-400 hover:text-red-600"
                      aria-label={`Remove keyword ${kw}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold">
                Extracted Job Titles ({draft.jobTitles.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Role titles detected in your CV experience section.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newJobTitle}
                onChange={(e) => setNewJobTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addJobTitle();
                  }
                }}
                placeholder="Add job title (e.g. Robotics Intern)"
                className="flex-1 min-w-0 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={addJobTitle}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {draft.jobTitles.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {draft.jobTitles.map((title, idx) => (
                  <div key={`${title}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <input
                      type="text"
                      value={title}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          jobTitles: p.jobTitles.map((t, i) => (i === idx ? e.target.value : t)),
                        }))
                      }
                      className="flex-1 min-w-0 bg-transparent focus:outline-none font-medium"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          jobTitles: p.jobTitles.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-slate-400 hover:text-red-600 p-1"
                      aria-label={`Remove ${title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Eligibility Fields */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h3 className="font-display text-base font-semibold">Eligibility Fields</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Degree Classification (as typed)
            </label>
            <input
              type="text"
              value={draft.eligibility.degreeClass}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  eligibility: { ...draft.eligibility, degreeClass: e.target.value },
                })
              }
              placeholder="e.g. 2:1 or 1st"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Percentage (as typed)
            </label>
            <input
              type="text"
              value={draft.eligibility.percentage}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  eligibility: { ...draft.eligibility, percentage: e.target.value },
                })
              }
              placeholder="e.g. 78"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              CGPA (as typed)
            </label>
            <input
              type="text"
              value={draft.eligibility.cgpa}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  eligibility: { ...draft.eligibility, cgpa: e.target.value },
                })
              }
              placeholder="e.g. 8.2"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Graduation Date
            </label>
            <input
              type="month"
              value={draft.eligibility.graduationDate}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  eligibility: { ...draft.eligibility, graduationDate: e.target.value },
                })
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Earliest Start Date (used by {'{{earliestStart}}'})
            </label>
            <input
              type="date"
              value={draft.eligibility.earliestStartDate}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  eligibility: { ...draft.eligibility, earliestStartDate: e.target.value },
                })
              }
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.eligibility.finalYearOnlyEligible}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    eligibility: {
                      ...draft.eligibility,
                      finalYearOnlyEligible: e.target.checked,
                    },
                  })
                }
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Currently enrolled / final-year eligible</span>
            </label>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
          <p className="font-medium text-slate-700 dark:text-slate-300">Visa sponsorship (worked out from your nationality)</p>
          {(['UK', 'India'] as const).map((m) => (
            <p key={m}>
              {m}:{' '}
              {sponsorshipNeededFor(draft.nationality, m)
                ? 'sponsorship needed, so jobs from licensed sponsors are favoured and adverts that refuse sponsorship are ranked lower.'
                : 'no sponsorship needed, because this is your home country.'}
            </p>
          ))}
          {!draft.nationality.trim() && (
            <p className="text-amber-600 dark:text-amber-400">Set your nationality above so this can be worked out.</p>
          )}
        </div>
      </div>

      {/* Default Cover Letter Template */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold">Default Cover Letter Template</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Placeholders: {'{{company}}, {{role}}, {{location}}, {{earliestStart}}, {{matchedSkills}}, {{topBullet}}, {{fullName}}'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDraft({ ...draft, coverLetterTemplate: DEFAULT_COVER_LETTER_TEMPLATE })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Default</span>
          </button>
        </div>
        <textarea
          rows={14}
          value={draft.coverLetterTemplate}
          onChange={(e) => setDraft({ ...draft, coverLetterTemplate: e.target.value })}
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 leading-relaxed"
        />
      </div>
    </form>
  );
}
