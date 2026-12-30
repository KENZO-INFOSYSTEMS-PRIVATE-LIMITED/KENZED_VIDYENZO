'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler } from '@/lib/api';
import type { BootModule, BootPayload } from '@/lib/types';
import { SignInView } from './auth/SignInView';
import { ChangePasswordDialog } from './auth/ChangePasswordDialog';
import { AppShell, homeHrefOf, moduleHref } from './layout/AppShell';
import { RecordTable } from './ui/RecordTable';
import { ToastProvider, useToast } from './ui/ToastProvider';
import { AnalyticsView, HomeView, ModulesView } from './views/OverviewViews';
import { AttendanceSheetView, AttendanceSummaryView, AttainmentView, ClearanceView, MarksheetView, MarksEntryView } from './views/AcademicViews';
import { CalendarMonthView, RolesView, SettingsView, TimetableGridView } from './views/AdminAndScheduleViews';
import { ApplicantPortalView, FacultyPortalView, StudentPortalView } from './views/PortalViews';

type Route = { kind: 'home' } | { kind: 'modules' } | { kind: 'module'; module: string; tab: string; params: URLSearchParams };

function parseRoute(hash: string): Route {
  const value = hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = value.split('?');
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'modules') return { kind: 'modules' };
  if (parts[0] === 'm' && parts[1] && parts[2]) {
    return { kind: 'module', module: parts[1], tab: parts[2], params: new URLSearchParams(query) };
  }
  return { kind: 'home' };
}

function ModuleLanding({ module }: { module?: BootModule }) {
  if (!module) return <p className="nil">No workspace sections are available for this account.</p>;
  return (
    <section className="panel">
      <h2>Work in {module.name.replace(/ Management$/, '')}</h2>
      <p>{module.desc}</p>
      <p className="hint">Choose a record area from the tabs above to search, review or update institute data.</p>
    </section>
  );
}

function ModuleContent({ boot, module, tab, params }: { boot: BootPayload; module: BootModule; tab: string; params: URLSearchParams }) {
  const entity = boot.entities[tab];
  if (entity && module.entities.includes(tab)) return <RecordTable key={`${module.id}:${tab}`} boot={boot} entityKey={tab} params={params} />;

  const key = `${module.id}/${tab}`;
  switch (key) {
    case 'analytics/charts': return <AnalyticsView />;
    case 'setup/settings': return <SettingsView boot={boot} />;
    case 'users/roles': return <RolesView />;
    case 'calendar/month': return <CalendarMonthView params={params} />;
    case 'timetable/grid': return <TimetableGridView boot={boot} />;
    case 'attendance/sheet': return <AttendanceSheetView boot={boot} params={params} />;
    case 'attendance/summary': return <AttendanceSummaryView />;
    case 'exams/marks': return <MarksEntryView boot={boot} params={params} />;
    case 'exams/marksheet': return <MarksheetView boot={boot} />;
    case 'completion/clearance': return <ClearanceView boot={boot} />;
    case 'obe/attainment': return <AttainmentView />;
    case 'studentportal/student': return <StudentPortalView />;
    case 'facultyportal/faculty': return <FacultyPortalView boot={boot} />;
    case 'applicantportal/applicant': return <ApplicantPortalView />;
    default: return <ModuleLanding module={module} />;
  }
}

function AppContent() {
  const toast = useToast();
  const [boot, setBoot] = useState<BootPayload | null>(null);
  const [checking, setChecking] = useState(true);
  const [hash, setHash] = useState('');
  const [changePassword, setChangePassword] = useState(false);

  const loadBoot = useCallback(async () => {
    const data = await api<BootPayload>('boot');
    setBoot(data);
    if (!window.location.hash) window.location.hash = homeHrefOf(data);
    return data;
  }, []);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    onHashChange();
    window.addEventListener('hashchange', onHashChange);
    setUnauthorizedHandler(() => setBoot(null));
    loadBoot().catch(error => {
      setBoot(null);
      if (error.message !== 'Please sign in.' && error.message !== 'Your session has ended. Please sign in again.') toast(error.message, true);
    }).finally(() => setChecking(false));
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      setUnauthorizedHandler(null);
    };
  }, [loadBoot, toast]);

  const route = useMemo(() => parseRoute(hash), [hash]);
  const home = boot ? homeHrefOf(boot) : '#/home';
  const activeModule = boot && route.kind === 'module' ? boot.modules.find(m => m.id === route.module) : undefined;
  const selectedView = activeModule && route.kind === 'module' ? activeModule.views.find(v => v.id === route.tab) : undefined;
  const selectedEntity = activeModule && route.kind === 'module' && activeModule.entities.includes(route.tab) ? boot?.entities[route.tab] : undefined;

  useEffect(() => {
    if (boot && route.kind === 'home' && hash === '#/home' && home !== '#/home') {
      window.location.hash = home;
      return;
    }
    if (!boot || route.kind !== 'module') return;
    if (!activeModule || (!selectedView && !selectedEntity)) window.location.hash = home;
  }, [activeModule, boot, home, route, selectedEntity, selectedView]);

  useEffect(() => {
    if (!boot) return;
    const screen = route.kind === 'home' ? 'Home' : route.kind === 'modules' ? 'All modules' : selectedView?.label || selectedEntity?.label || activeModule?.name || 'Workspace';
    document.title = `${screen} · ${boot.institute} | Vidyenzo`;
  }, [activeModule, boot, route, selectedEntity, selectedView]);

  const signOut = async () => {
    try {
      await api('logout', { method: 'POST' });
      setBoot(null);
      window.location.hash = '';
    } catch (error: any) {
      toast(error.message, true);
    }
  };

  if (checking) {
    return <main className="gate" aria-busy="true"><section className="board"><h1>Vidyenzo</h1><p>Opening your institute workspace…</p></section></main>;
  }
  if (!boot) return <SignInView onSignedIn={async () => { await loadBoot(); }} />;

  const title = selectedView?.label || selectedEntity?.label || activeModule?.name || '';
  return (
    <>
      <AppShell
        boot={boot}
        activeHash={hash}
        activeRoute={route.kind === 'module' ? 'm' : route.kind}
        activeModule={route.kind === 'module' ? route.module : undefined}
        onSignOut={signOut}
        onChangePassword={() => setChangePassword(true)}
      >
        {boot.user.mustChange && <ChangePasswordDialog forced onSuccess={loadBoot} />}
        {route.kind === 'home' ? (
          boot.user.kind === 'employee'
            ? boot.user.role === 'faculty' ? <FacultyPortalView boot={boot} /> : <HomeView boot={boot} />
            : boot.user.kind === 'student' ? <StudentPortalView /> : <ApplicantPortalView />
        ) : route.kind === 'modules' ? (
          <ModulesView boot={boot} />
        ) : activeModule ? (
          <>
            <div className="head">
              <h1>{title}</h1>
              <p>{activeModule.desc}</p>
            </div>
            <nav className="tabs" aria-label={`${activeModule.name} sections`}>
              {activeModule.views.map(view => (
                <a key={view.id} href={moduleHref(activeModule.id, view.id)} aria-current={route.tab === view.id ? 'page' : undefined}>{view.label}</a>
              ))}
              {activeModule.entities.map(key => (
                <a key={key} href={moduleHref(activeModule.id, key)} aria-current={route.tab === key ? 'page' : undefined}>{boot.entities[key].label}</a>
              ))}
            </nav>
            <ModuleContent boot={boot} module={activeModule} tab={route.tab} params={route.params} />
          </>
        ) : (
          <ModulesView boot={boot} />
        )}
      </AppShell>
      {changePassword && !boot.user.mustChange && (
        <ChangePasswordDialog
          onClose={() => setChangePassword(false)}
          onSuccess={async () => {
            await loadBoot();
            setChangePassword(false);
          }}
        />
      )}
    </>
  );
}

export function VidyenzoApp() {
  return <ToastProvider><AppContent /></ToastProvider>;
}
