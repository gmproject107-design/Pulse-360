import React, { useCallback, useEffect, useState } from 'react';
import type { PublicOrgPayload } from './lib/api';
import {
  fetchCurrentUserProfile,
  fetchPublicOrg,
  logoutSession,
  setApiToken,
} from './lib/api';
import { signOutFirebase } from './lib/firebase';
import type { AccessLevel, ScreenId, SupportedLanguage, UserSessionProfile } from './shared/types';
import { AccessMatrixScreen } from './components/AccessMatrixScreen';
import { ActionsScreen } from './components/ActionsScreen';
import { AdminScreen } from './components/AdminScreen';
import { AlertsScreen } from './components/AlertsScreen';
import { AuditorScreen } from './components/AuditorScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GovernanceScreen } from './components/GovernanceScreen';
import { Layout } from './components/Layout';
import { LoginScreen } from './components/LoginScreen';
import { ReportsScreen } from './components/ReportsScreen';
import { SecuritySettingsScreen } from './components/SecuritySettingsScreen';
import { SurveyScreen } from './components/SurveyScreen';
import { ValidationScreen } from './components/ValidationScreen';

type PortalPath = '/employee' | '/manager' | '/admin' | '/auditor';

function getPortalPathForRole(level: AccessLevel): PortalPath {
  if (level === 'employee_worker') return '/employee';
  if (level === 'super_admin' || level === 'admin') return '/admin';
  if (level === 'auditor') return '/auditor';
  return '/manager';
}

function isPortalPathAllowed(pathname: string, level: AccessLevel): boolean {
  const canonical = getPortalPathForRole(level);
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/login') return false;
  return clean === canonical;
}

function pickInitialScreen(profile: UserSessionProfile): ScreenId {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if ((params.has('site') || params.has('project')) && profile.allowedScreens.includes('survey')) {
      return 'survey';
    }
  }
  if (profile.accessLevel === 'employee_worker') return 'survey';
  if (profile.accessLevel === 'super_admin' || profile.accessLevel === 'admin') return 'admin';
  if (profile.accessLevel === 'auditor') return 'auditor';
  if (profile.allowedScreens.includes('dashboard')) return 'dashboard';
  return profile.allowedScreens[0] ?? 'governance';
}

export default function App() {
  const [org, setOrg] = useState<PublicOrgPayload | null>(null);
  const [profile, setProfile] = useState<UserSessionProfile | null>(null);
  const [preferredLanguage, setPreferredLanguage] = useState<SupportedLanguage>('en');
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [activeScreen, setActiveScreen] = useState<ScreenId>('survey');
  const [portalNotice, setPortalNotice] = useState<string | null>(null);
  const [minGroupSize, setMinGroupSize] = useState(10);
  const [idleSeconds, setIdleSeconds] = useState(1200);
  const [bootError, setBootError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('pulse360-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('pulse360-theme', theme);
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const loadOrg = useCallback(() => {
    fetchPublicOrg()
      .then((res) => {
        setOrg(res);
        setMinGroupSize(res.minGroupSizeFloor);
      })
      .catch((err) => setBootError(err instanceof Error ? err.message : 'Unable to boot Pulse360.'));
  }, []);

  useEffect(() => {
    loadOrg();
  }, [loadOrg]);

  const handleLogout = useCallback(
    async (reason?: string) => {
      await logoutSession(reason);
      setProfile(null);
      setAlreadySubmitted(false);
      setPortalNotice(null);
      if (typeof window !== 'undefined') {
        const search = window.location.search;
        window.history.replaceState(null, '', `/login${search}`);
      }
      await signOutFirebase().catch(() => {});
      loadOrg();
    },
    [loadOrg],
  );

  // Enforce strict portal URL routing and block direct URL access to other portals
  const enforcePortalUrl = useCallback(() => {
    if (typeof window === 'undefined') return;
    const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (!profile) {
      if (cleanPath === '/employee' || cleanPath === '/manager' || cleanPath === '/admin' || cleanPath === '/auditor') {
        window.history.replaceState(null, '', `/login${window.location.search}`);
      }
      return;
    }
    const targetPortal = getPortalPathForRole(profile.accessLevel);
    if (!isPortalPathAllowed(cleanPath, profile.accessLevel)) {
      if (cleanPath !== '/' && cleanPath !== '/login') {
        setPortalNotice(
          `Direct access to "${cleanPath}" is blocked for your account role. Redirected to your ${targetPortal.slice(1)} portal.`,
        );
      }
      window.history.replaceState(null, '', `${targetPortal}${window.location.search}`);
    }
  }, [profile]);

  useEffect(() => {
    enforcePortalUrl();
    window.addEventListener('popstate', enforcePortalUrl);
    return () => window.removeEventListener('popstate', enforcePortalUrl);
  }, [enforcePortalUrl]);

  // Configurable Session Timeout + Shared Site Device Auto-Logout
  useEffect(() => {
    if (!profile || !org) return;
    const totalSec = profile.sharedDeviceMode
      ? org.sharedDeviceTimeoutSeconds
      : org.sessionTimeoutMinutes * 60;
    setIdleSeconds(totalSec);

    const resetTimer = () => setIdleSeconds(totalSec);
    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);

    const interval = setInterval(() => {
      setIdleSeconds((prev) => {
        if (prev <= 1) {
          void handleLogout(profile.sharedDeviceMode ? 'shared_device_idle_timeout' : 'idle_timeout');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      clearInterval(interval);
    };
  }, [profile, org, handleLogout]);

  const handleAuthenticated = (
    nextProfile: UserSessionProfile,
    token: string,
    sharedDevice: boolean,
    chosenLanguage: SupportedLanguage,
  ) => {
    setApiToken(token, nextProfile.totpVerified);
    setPreferredLanguage(chosenLanguage);
    setPortalNotice(null);
    setProfile({ ...nextProfile, sharedDeviceMode: sharedDevice });
    setActiveScreen(pickInitialScreen(nextProfile));
    if (typeof window !== 'undefined') {
      const targetPortal = getPortalPathForRole(nextProfile.accessLevel);
      window.history.replaceState(null, '', `${targetPortal}${window.location.search}`);
    }
    fetchCurrentUserProfile('monthly')
      .then((me) => setAlreadySubmitted(me.alreadySubmittedCurrentPeriod))
      .catch(() => {});
  };

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 text-sm text-rose-800">
          {bootError}
        </div>
      </div>
    );
  }

  if (!org) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Initializing Pulse360...
      </div>
    );
  }

  return (
    <ErrorBoundary>
      {!profile ? (
        <LoginScreen
          org={org}
          onAuthenticated={handleAuthenticated}
          onOrgUpdated={loadOrg}
        />
      ) : (
        <Layout
          profile={profile}
          activeScreen={activeScreen}
          onNavigate={(screen) => {
            if (profile.allowedScreens.includes(screen)) {
              setActiveScreen(screen);
            }
          }}
          onLogout={handleLogout}
          idleSecondsRemaining={idleSeconds}
          theme={theme}
          onToggleTheme={toggleTheme}
          portalNotice={portalNotice}
          onDismissPortalNotice={() => setPortalNotice(null)}
        >
          {activeScreen === 'survey' && profile.allowedScreens.includes('survey') && (
            <SurveyScreen
              org={org}
              profile={profile}
              alreadySubmitted={alreadySubmitted}
              initialLanguage={preferredLanguage}
              onSurveySubmitted={() => setAlreadySubmitted(true)}
            />
          )}
          {activeScreen === 'dashboard' && profile.allowedScreens.includes('dashboard') && (
            <DashboardScreen
              org={org}
              profile={profile}
              minGroupSize={minGroupSize}
              onChangeMinGroupSize={setMinGroupSize}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          )}
          {activeScreen === 'alerts' && profile.allowedScreens.includes('alerts') && (
            <AlertsScreen
              minGroupSize={minGroupSize}
              onActionCreated={() => {}}
            />
          )}
          {activeScreen === 'validation' && profile.allowedScreens.includes('validation') && (
            <ValidationScreen minGroupSize={minGroupSize} />
          )}
          {activeScreen === 'actions' && profile.allowedScreens.includes('actions') && (
            <ActionsScreen org={org} />
          )}
          {activeScreen === 'reports' && profile.allowedScreens.includes('reports') && (
            <ReportsScreen minGroupSize={minGroupSize} />
          )}
          {activeScreen === 'admin' && profile.allowedScreens.includes('admin') && (
            <AdminScreen org={org} profile={profile} onOrgUpdated={loadOrg} />
          )}
          {activeScreen === 'security' &&
            profile.accessLevel === 'super_admin' &&
            profile.allowedScreens.includes('security') && (
              <SecuritySettingsScreen
                onPolicyUpdated={loadOrg}
                onForceSignOut={() => void handleLogout('reauth_mfa')}
              />
            )}
          {activeScreen === 'auditor' && profile.allowedScreens.includes('auditor') && (
            <AuditorScreen />
          )}
          {activeScreen === 'access_matrix' && (
            <AccessMatrixScreen org={org} currentAccessLevel={profile.accessLevel} />
          )}
          {activeScreen === 'governance' && (
            <GovernanceScreen org={org} profile={profile} minGroupSize={minGroupSize} />
          )}
        </Layout>
      )}
    </ErrorBoundary>
  );
}
