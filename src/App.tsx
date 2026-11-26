import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AddJobModal } from './components/AddJobModal';
import { AuthGate } from './components/AuthGate';
import { Layout, type NavRoute } from './components/Layout';
import { api, ApiError, type BootstrapPayload } from './lib/api';
import { DashboardPage } from './pages/DashboardPage';
import { JobDetailPage } from './pages/JobDetailPage';
import { JobSearchPage } from './pages/JobSearchPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { TopMatchesPage } from './pages/TopMatchesPage';
import { TrackerPage } from './pages/TrackerPage';
import { VisaPage } from './pages/VisaPage';
import { analyzeJob } from './shared/analysis';
import type { AuthSessionResponse, JobRecord, SponsorMatchResult } from './shared/types';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('jobdeck-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('jobdeck-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);

  const [workspace, setWorkspace] = useState<BootstrapPayload | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState('');

  const [route, setRoute] = useState<NavRoute>('dashboard');
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [addJobOpen, setAddJobOpen] = useState(false);

  const checkSession = useCallback(async () => {
    setSessionLoading(true);
    try {
      const s = await api.getSession();
      setSession(s);
    } catch (err) {
      setSession({
        authenticated: false,
        dbConfigured: false,
        demoMode: false,
        authMode: 'needs_setup',
        dbError: err instanceof Error ? err.message : 'Unable to reach server',
      });
    } finally {
      setSessionLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setWorkspaceLoading(true);
    setWorkspaceError('');
    try {
      const data = await api.bootstrap();
      setWorkspace(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSession((prev) => (prev ? { ...prev, authenticated: false } : null));
      } else {
        setWorkspaceError(err instanceof Error ? err.message : 'Failed to load workspace');
      }
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (session?.authenticated && (session.dbConfigured || session.demoMode)) {
      loadWorkspace();
    }
  }, [session?.authenticated, session?.dbConfigured, session?.demoMode, loadWorkspace]);

  const handleAuthenticated = () => {
    setSession((prev) => (prev ? { ...prev, authenticated: true } : null));
    loadWorkspace();
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setWorkspace(null);
    setRoute('dashboard');
    setSelectedJobId(null);
    checkSession();
  };

  const handleJobCreated = (job: JobRecord) => {
    setWorkspace((prev) =>
      prev ? { ...prev, jobs: [job, ...prev.jobs] } : prev
    );
    // Refresh bootstrap in background so sponsor match for new job is populated
    loadWorkspace();
    setSelectedJobId(job.id);
    setRoute('job');
  };

  const handleJobUpdated = (
    updated: JobRecord,
    newMatches?: Record<string, SponsorMatchResult>
  ) => {
    setWorkspace((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        jobs: prev.jobs.map((j) => (j.id === updated.id ? updated : j)),
        sponsorMatches: newMatches
          ? { ...prev.sponsorMatches, ...newMatches }
          : prev.sponsorMatches,
      };
    });
  };

  const handleJobDeleted = (jobId: number) => {
    setWorkspace((prev) => {
      if (!prev) return prev;
      return { ...prev, jobs: prev.jobs.filter((j) => j.id !== jobId) };
    });
    setSelectedJobId(null);
    setRoute('dashboard');
  };

  const handleSelectJob = (jobId: number) => {
    const target = workspace?.jobs.find((j) => j.id === jobId);
    if (target?.isNew) {
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              jobs: prev.jobs.map((j) => (j.id === jobId ? { ...j, isNew: false } : j)),
            }
          : prev
      );
      api.markJobViewed(jobId).catch(() => {
        // non-blocking
      });
    }
    setSelectedJobId(jobId);
    setRoute('job');
  };

  const handleQuickSearchNow = async () => {
    setRoute('search');
    try {
      const res = await api.runJobSearch();
      setWorkspace((prev) =>
        prev ? { ...prev, fetchProgress: res.progress } : prev
      );
      if (!res.progress?.running) {
        loadWorkspace();
      }
    } catch {
      // JobSearchPage shows any error via status/manual trigger
    }
  };

  const topMatchThreshold = workspace?.settings?.topMatchThreshold ?? 75;
  const topMatchCount = useMemo(() => {
    if (!workspace) return 0;
    return workspace.jobs.filter((j) => {
      if (j.status === 'Dismissed' || j.archived) return false;
      return analyzeJob(j, workspace.profile, workspace.settings).score.total >= topMatchThreshold;
    }).length;
  }, [workspace, topMatchThreshold]);

  if (sessionLoading || !session) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500 dark:text-slate-400">Checking session...</div>
      </div>
    );
  }

  if (!session.authenticated || (!session.dbConfigured && !session.demoMode)) {
    return (
      <AuthGate
        session={session}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onAuthenticated={handleAuthenticated}
        onRetrySession={checkSession}
      />
    );
  }

  const activeJob =
    route === 'job' && selectedJobId != null && workspace
      ? workspace.jobs.find((j) => j.id === selectedJobId) || null
      : null;

  const pageTitleMap: Record<NavRoute, string> = {
    dashboard: 'Dashboard',
    'top-matches': 'Top Matches',
    saved: 'Saved',
    search: 'Job Search & Logs',
    tracker: 'Application Tracker',
    visa: 'Sponsor Register',
    profile: 'Profile & CV',
    settings: 'Settings',
    job: activeJob ? `${activeJob.title} — ${activeJob.company}` : 'Job Analysis',
  };

  return (
    <Layout
      activeRoute={route}
      pageTitle={pageTitleMap[route]}
      demoMode={Boolean(workspace?.demoMode ?? session.demoMode)}
      topMatchCount={workspace ? topMatchCount : undefined}
      onNavigate={(r) => setRoute(r)}
      onOpenAddJob={() => setAddJobOpen(true)}
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      onLogout={handleLogout}
    >
      {workspaceLoading && !workspace ? (
        <div className="space-y-4">
          <div className="h-32 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        </div>
      ) : workspaceError && !workspace ? (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 p-6 space-y-3">
          <h2 className="font-display text-lg font-semibold text-red-700 dark:text-red-400">
            Error Loading Workspace
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">{workspaceError}</p>
          <button
            type="button"
            onClick={loadWorkspace}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white"
          >
            Retry
          </button>
        </div>
      ) : workspace ? (
        <>
          {route === 'dashboard' && (
            <DashboardPage
              jobs={workspace.jobs}
              profile={workspace.profile}
              settings={workspace.settings}
              sponsorMatches={workspace.sponsorMatches}
              fetchRunning={Boolean(workspace.fetchProgress?.running)}
              onSelectJob={handleSelectJob}
              onOpenAddJob={() => setAddJobOpen(true)}
              onOpenJobSearch={() => setRoute('search')}
              onQuickSearchNow={handleQuickSearchNow}
              onNavigateVisa={() => setRoute('visa')}
            />
          )}

          {(route === 'top-matches' || route === 'saved') && (
            <TopMatchesPage
              archivedView={route === 'saved'}
              jobs={workspace.jobs}
              profile={workspace.profile}
              settings={workspace.settings}
              sponsorMatches={workspace.sponsorMatches}
              onJobUpdated={handleJobUpdated}
              onProfileSaved={(p) =>
                setWorkspace((prev) => (prev ? { ...prev, profile: p } : prev))
              }
              onSelectJob={handleSelectJob}
              onGoToSettings={() => setRoute('settings')}
              onGoToSearch={() => setRoute('search')}
            />
          )}

          {route === 'search' && (
            <JobSearchPage
              settings={workspace.settings}
              profile={workspace.profile}
              jobs={workspace.jobs}
              savedSearches={workspace.savedSearches}
              sourceAvailability={workspace.sourceAvailability}
              sourceLogs={workspace.sourceLogs}
              initialProgress={workspace.fetchProgress}
              onSearchesChanged={(searches) =>
                setWorkspace((prev) =>
                  prev ? { ...prev, savedSearches: searches } : prev
                )
              }
              onWorkspaceRefresh={loadWorkspace}
              onGoToSettings={() => setRoute('settings')}
              onOpenTopMatches={() => setRoute('top-matches')}
              onSelectJob={handleSelectJob}
            />
          )}

          {route === 'tracker' && (
            <TrackerPage
              jobs={workspace.jobs}
              profile={workspace.profile}
              settings={workspace.settings}
              onJobUpdated={(j) => handleJobUpdated(j)}
              onSelectJob={handleSelectJob}
            />
          )}

          {route === 'visa' && (
            <VisaPage
              settings={workspace.settings}
              sponsorMeta={workspace.sponsorMeta}
              onSponsorsChanged={loadWorkspace}
              onGoToSettings={() => setRoute('settings')}
            />
          )}

          {route === 'profile' && (
            <ProfilePage
              profile={workspace.profile}
              onProfileSaved={(p) =>
                setWorkspace((prev) => (prev ? { ...prev, profile: p } : prev))
              }
            />
          )}

          {route === 'settings' && (
            <SettingsPage
              settings={workspace.settings}
              onSettingsSaved={(s, avail) =>
                setWorkspace((prev) =>
                  prev
                    ? {
                        ...prev,
                        settings: s,
                        sourceAvailability: avail || prev.sourceAvailability,
                      }
                    : prev
                )
              }
            />
          )}

          {route === 'job' && activeJob && (
            <JobDetailPage
              key={activeJob.id}
              job={activeJob}
              profile={workspace.profile}
              settings={workspace.settings}
              sponsorMatch={
                workspace.sponsorMatches[activeJob.company] || {
                  status:
                    workspace.sponsorMeta.totalCount === 0
                      ? 'Register not uploaded'
                      : 'Not found',
                  candidates: [],
                }
              }
              onBack={() => setRoute('dashboard')}
              onJobUpdated={handleJobUpdated}
              onJobDeleted={handleJobDeleted}
            />
          )}

          <AddJobModal
            open={addJobOpen}
            settings={workspace.settings}
            onClose={() => setAddJobOpen(false)}
            onCreated={handleJobCreated}
            onRememberedHostsUpdated={(hosts) =>
              setWorkspace((prev) =>
                prev
                  ? {
                      ...prev,
                      settings: { ...prev.settings, rememberedChallengeHosts: hosts },
                    }
                  : prev
              )
            }
          />
        </>
      ) : null}
    </Layout>
  );
}
