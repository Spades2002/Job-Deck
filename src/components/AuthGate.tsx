import React, { useState } from 'react';
import { AlertTriangle, Lock, Moon, RefreshCw, ShieldAlert, Sun } from 'lucide-react';
import type { AuthSessionResponse } from '../shared/types';
import { api } from '../lib/api';

interface AuthGateProps {
  session: AuthSessionResponse;
  darkMode: boolean;
  onToggleDark: () => void;
  onAuthenticated: () => void;
  onRetrySession: () => void;
}

export function AuthGate({
  session,
  darkMode,
  onToggleDark,
  onAuthenticated,
  onRetrySession,
}: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (session.authMode === 'needs_setup') {
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        await api.setupPassword(password);
        onAuthenticated();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to configure password');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError('Enter your workspace password.');
      return;
    }
    setSubmitting(true);
    try {
      await api.login(password);
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          JobDeck
        </span>
        <button
          type="button"
          onClick={onToggleDark}
          aria-label="Toggle theme"
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{darkMode ? 'Light' : 'Dark'}</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        {!session.dbConfigured && !session.demoMode ? (
          <div className="w-full max-w-lg rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h1 className="font-display text-xl font-semibold">Database Connection Required</h1>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  JobDeck stores your profile, jobs, and sponsor register in Postgres via{' '}
                  <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    DATABASE_URL
                  </code>
                  . Tables are created automatically on first connection.
                </p>
              </div>
            </div>

            {session.dbError && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 p-3 text-xs font-mono text-red-700 dark:text-red-300 break-words">
                {session.dbError}
              </div>
            )}

            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <p>1. Set <code className="font-mono">DATABASE_URL</code> in your environment variables / Secrets.</p>
              <p>2. Optionally set <code className="font-mono">APP_PASSWORD</code> (or claim one on first launch).</p>
            </div>

            <button
              type="button"
              onClick={onRetrySession}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Connection</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-700 dark:text-blue-400">
                <Lock className="w-4 h-4" />
                <span>Private Workspace</span>
              </div>
              <h1 className="font-display text-2xl font-semibold tracking-tight">
                {session.authMode === 'needs_setup' ? 'Set Workspace Password' : 'Unlock JobDeck'}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {session.authMode === 'needs_setup'
                  ? 'APP_PASSWORD is not set in environment variables. Claim this workspace by setting a password now.'
                  : 'Enter your password to start an httpOnly session.'}
              </p>
            </div>

            {session.demoMode && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  Running in preview demo mode because <code className="font-mono">DATABASE_URL</code> is not set. Data is stored in memory only and is not saved.
                </span>
              </div>
            )}

            {error && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  autoComplete={session.authMode === 'needs_setup' ? 'new-password' : 'current-password'}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="Enter password"
                />
              </div>

              {session.authMode === 'needs_setup' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    placeholder="Re-enter password"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white transition-colors"
            >
              {submitting
                ? 'Verifying...'
                : session.authMode === 'needs_setup'
                ? 'Save Password & Enter'
                : 'Unlock Workspace'}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
