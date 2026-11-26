import React, { useState } from 'react';
import { api } from '../lib/api';
import { analyzeJob, formatDateDDMMYYYY } from '../shared/analysis';
import type { AppSettings, JobRecord, JobStatus, ProfileData } from '../shared/types';

interface TrackerPageProps {
  jobs: JobRecord[];
  profile: ProfileData;
  settings: AppSettings;
  onJobUpdated: (job: JobRecord) => void;
  onSelectJob: (jobId: number) => void;
}

const COLUMNS: JobStatus[] = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'];

export function TrackerPage({
  jobs,
  profile,
  settings,
  onJobUpdated,
  onSelectJob,
}: TrackerPageProps) {
  const [editingJobId, setEditingJobId] = useState<number | null>(null);
  const [draftDeadline, setDraftDeadline] = useState('');
  const [draftFollowUp, setDraftFollowUp] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const handleStatusChange = async (job: JobRecord, newStatus: JobStatus) => {
    setError('');
    setSavingId(job.id);
    try {
      const res = await api.updateJob(job.id, { status: newStatus });
      onJobUpdated(res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setSavingId(null);
    }
  };

  const openEditor = (job: JobRecord) => {
    setEditingJobId(job.id);
    setDraftDeadline(job.deadline || '');
    setDraftFollowUp(job.followUpDate || '');
    setDraftNotes(job.notes || '');
  };

  const saveTrackerFields = async (jobId: number) => {
    setError('');
    setSavingId(jobId);
    try {
      const res = await api.updateJob(jobId, {
        deadline: draftDeadline,
        followUpDate: draftFollowUp,
        notes: draftNotes,
      });
      onJobUpdated(res.job);
      setEditingJobId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save tracker notes');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4 items-start">
        {COLUMNS.map((col) => {
          const colJobs = jobs.filter((j) => j.status === col);
          return (
            <div
              key={col}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 p-3 space-y-3 min-h-[260px]"
            >
              <div className="flex items-center justify-between px-1">
                <h2 className="font-display text-sm font-semibold">{col}</h2>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {colJobs.length}
                </span>
              </div>

              {colJobs.length === 0 ? (
                <div className="text-xs text-slate-400 dark:text-slate-500 py-8 text-center">
                  No jobs in {col}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {colJobs.map((job) => {
                    const score = analyzeJob(job, profile, settings).score.total;
                    const isEditing = editingJobId === job.id;

                    return (
                      <div
                        key={job.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectJob(job.id)}
                            className="text-left font-medium text-sm text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 leading-snug"
                          >
                            {job.title}
                          </button>
                          <span className="text-xs font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400 shrink-0">
                            {score}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          {job.company} · {job.market}
                        </div>

                        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 space-y-0.5">
                          {job.deadline && <div>Deadline: {formatDateDDMMYYYY(job.deadline)}</div>}
                          {job.followUpDate && (
                            <div>Follow-up: {formatDateDDMMYYYY(job.followUpDate)}</div>
                          )}
                        </div>

                        {job.notes && !isEditing && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                            {job.notes}
                          </p>
                        )}

                        {isEditing ? (
                          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Deadline
                              </label>
                              <input
                                type="date"
                                value={draftDeadline}
                                onChange={(e) => setDraftDeadline(e.target.value)}
                                className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Follow-up Date
                              </label>
                              <input
                                type="date"
                                value={draftFollowUp}
                                onChange={(e) => setDraftFollowUp(e.target.value)}
                                className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Notes
                              </label>
                              <textarea
                                rows={2}
                                value={draftNotes}
                                onChange={(e) => setDraftNotes(e.target.value)}
                                className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingJobId(null)}
                                className="px-2 py-1 text-xs text-slate-600 dark:text-slate-400"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingId === job.id}
                                onClick={() => saveTrackerFields(job.id)}
                                className="px-2.5 py-1 text-xs font-medium rounded bg-blue-700 text-white"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <select
                              value={job.status}
                              disabled={savingId === job.id}
                              onChange={(e) =>
                                handleStatusChange(job, e.target.value as JobStatus)
                              }
                              aria-label={`Move ${job.title} to status`}
                              className="text-xs px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              {COLUMNS.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => openEditor(job)}
                              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              Edit dates/notes
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
