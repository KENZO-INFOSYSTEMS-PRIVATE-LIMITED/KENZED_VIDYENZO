'use client';
import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { PublicInfo } from '@/lib/types';
import { Logo } from '../layout/Logo';
import { useToast } from '../ui/ToastProvider';
import { ApplyDialog } from './ApplyDialog';

const DEMO_ROLES: Record<string, string> = {
  admin: 'Administrator',
  principal: 'Principal',
  registrar: 'Registrar',
  accounts: 'Accounts',
  faculty: 'Faculty',
  hr: 'HR',
  librarian: 'Librarian',
  warden: 'Warden',
  medical: 'Medical',
  placement: 'Placement',
  frontdesk: 'Front desk',
  student: 'Student',
  applicant: 'Applicant',
};

export function SignInView({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const toast = useToast();
  const [info, setInfo] = useState<PublicInfo>({ programs: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showApply, setShowApply] = useState(false);

  useEffect(() => {
    document.title = 'Sign in · Vidyenzo';
    document.body.classList.remove('nav');
    api<PublicInfo>('public/info')
      .then(setInfo)
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = Object.fromEntries(new FormData(e.currentTarget));
      await api('login', { method: 'POST', body });
      await onSignedIn();
    } catch (err: any) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async (role: string) => {
    try {
      await api('demo-login', { method: 'POST', body: { role } });
      window.location.hash = '';
      await onSignedIn();
    } catch (err: any) {
      toast(err.message, true);
    }
  };

  return (
    <div className="gate">
      <section className="board">
        <Logo />
        <h1>Vidyenzo</h1>
        <p>One place to run {info.institute || 'your institute'}, from the first enquiry to the alumni network.</p>
        <small>Developed by Kenzo Infosystems Private Limited</small>
      </section>
      <section className="door">
        <form onSubmit={handleLogin}>
          <h2>Sign in</h2>
          <div className="field">
            <label htmlFor="u">Username</label>
            <input id="u" name="username" autoComplete="username" autoCapitalize="none" required />
          </div>
          <div className="field">
            <label htmlFor="p">Password</label>
            <input id="p" name="password" type="password" autoComplete="current-password" required />
          </div>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy}>
            Sign in
          </button>
          <p className="hint">Students use their roll number. Staff use their email. Forgotten passwords are reset by the administrator.</p>
        </form>

        {info.open && (
          <p className="apply">
            <button type="button" onClick={() => setShowApply(true)}>
              Apply for admission
            </button>
          </p>
        )}

        {info.demo && (
          <div className="demo">
            <h3>Try the demo as</h3>
            {Object.entries(DEMO_ROLES).map(([k, l]) => (
              <button key={k} type="button" className="small" onClick={() => handleDemo(k)}>
                {l}
              </button>
            ))}
          </div>
        )}
      </section>

      {showApply && (
        <ApplyDialog
          info={info}
          onClose={() => setShowApply(false)}
          onSuccess={async appNo => {
            setShowApply(false);
            await onSignedIn();
            toast(`Application ${appNo} submitted.`);
          }}
        />
      )}
    </div>
  );
}
