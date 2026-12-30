'use client';
import React, { useState } from 'react';
import type { BootModule, BootPayload } from '@/lib/types';
import { Logo } from './Logo';

export const moduleHref = (m: string, tab: string) => `#/m/${m}/${tab}`;
export const firstTabOf = (m: BootModule) => (m.views[0] || {}).id || m.entities[0];
export const homeHrefOf = (boot: BootPayload) =>
  boot.user.kind === 'student'
    ? moduleHref('studentportal', 'student')
    : boot.user.kind === 'applicant'
      ? moduleHref('applicantportal', 'applicant')
      : boot.user.role === 'faculty'
        ? moduleHref('facultyportal', 'faculty')
        : '#/home';

export function AppShell({
  boot,
  activeHash,
  activeRoute,
  activeModule,
  onSignOut,
  onChangePassword,
  children,
}: {
  boot: BootPayload;
  activeHash: string;
  activeRoute: string;
  activeModule?: string;
  onSignOut: () => void;
  onChangePassword: () => void;
  children: React.ReactNode;
}) {
  const [filter, setFilter] = useState('');
  const home = homeHrefOf(boot);
  const findMod = (id: string) => boot.modules.find(m => m.id === id);

  const toggleNav = () => document.body.classList.toggle('nav');
  const closeNav = () => document.body.classList.remove('nav');

  const mobLinks: Array<[string, string]> = [
    [home, 'Home'],
    ...(findMod('timetable') ? [[moduleHref('timetable', 'grid'), 'Timetable'] as [string, string]] : []),
    ...(boot.user.kind === 'student'
      ? [[moduleHref('exams', 'marksheet'), 'Results'] as [string, string]]
      : findMod('attendance') && boot.user.kind === 'employee'
        ? [[moduleHref('attendance', firstTabOf(findMod('attendance')!)), 'Attendance'] as [string, string]]
        : []),
    ...(findMod('messaging') ? [[moduleHref('messaging', 'inbox'), 'Inbox'] as [string, string]] : []),
  ];

  const q = filter.toLowerCase();

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside id="side" onClick={e => { if ((e.target as HTMLElement).closest('a')) closeNav(); }}>
        <a className="brand" href={home}>
          <Logo />
          <span>
            <b>Vidyenzo</b>
            <small>by Kenzo Infosystems</small>
          </span>
        </a>
        <input
          type="search"
          id="find"
          placeholder="Find a module"
          aria-label="Find a module"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              const first = document.querySelector<HTMLAnchorElement>('#side details:not([hidden]) a:not([hidden])');
              first?.click();
            }
          }}
        />
        <nav aria-label="Modules">
          <a href={home} className="top" aria-current={activeHash === home ? 'page' : undefined}>
            Home
          </a>
          {boot.modules.length > 6 && (
            <a href="#/modules" className="top" aria-current={activeRoute === 'modules' ? 'page' : undefined}>
              All modules
            </a>
          )}
          {boot.groups.map(g => {
            const ms = boot.modules.filter(m => m.group === g);
            if (!ms.length) return null;
            const visible = ms.filter(m => !q || m.name.toLowerCase().includes(q));
            const groupOpen = !!q || ms.some(m => m.id === activeModule);
            return (
              <details key={g} open={groupOpen || undefined} hidden={q ? visible.length === 0 : false}>
                <summary>{g}</summary>
                {ms.map(m => (
                  <a
                    key={m.id}
                    href={moduleHref(m.id, firstTabOf(m))}
                    hidden={q ? !m.name.toLowerCase().includes(q) : false}
                    aria-current={activeRoute === 'm' && activeModule === m.id ? 'page' : undefined}
                  >
                    {m.name.replace(/ Management$/, '').replace(' (Koha)', '')}
                  </a>
                ))}
              </details>
            );
          })}
        </nav>
      </aside>

      <div
        id="col"
        onClick={e => {
          if (document.body.classList.contains('nav') && !(e.target as HTMLElement).closest('#menu')) closeNav();
        }}
      >
        <header id="bar">
          <button type="button" className="icon" id="menu" aria-label="Open menu" onClick={toggleNav}>
            ☰
          </button>
          <span className="inst">{boot.institute}</span>
          <span className="gap" />
          {findMod('messaging') && (
            <a className="bell" href={moduleHref('messaging', 'inbox')}>
              Inbox{boot.unread > 0 && <> <b>{boot.unread}</b></>}
            </a>
          )}
          <details className="me">
            <summary>{boot.user.name}</summary>
            <div>
              <small>
                {boot.user.roleName}
                <br />
                {boot.user.username}
              </small>
              <button type="button" onClick={onChangePassword}>
                Change password
              </button>
              <button type="button" onClick={onSignOut}>
                Sign out
              </button>
            </div>
          </details>
        </header>

        <main id="main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav id="tabs" aria-label="Quick links">
        {mobLinks.map(([h, l]) => (
          <a key={h} href={h} aria-current={activeHash === h ? 'page' : undefined}>
            {l}
          </a>
        ))}
        <button type="button" onClick={toggleNav}>
          Menu
        </button>
      </nav>
    </>
  );
}
