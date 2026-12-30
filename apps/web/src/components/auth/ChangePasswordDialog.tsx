'use client';
import React, { useState } from 'react';
import { api } from '@/lib/api';
import { Dialog } from '../ui/Dialog';

export function ChangePasswordDialog({
  forced,
  onSuccess,
  onClose,
}: {
  forced?: boolean;
  onSuccess: () => void;
  onClose?: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const b = Object.fromEntries(new FormData(e.currentTarget));
      if (b.password !== b.again) throw new Error('The new passwords do not match.');
      await api('password', { method: 'POST', body: b });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Could not change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={forced ? 'Choose your own password' : 'Change password'}
      locked={forced}
      onClose={forced ? undefined : onClose}
      footer={
        <button type="submit" form="vz-cp" className="primary" disabled={busy}>
          Save password
        </button>
      }
    >
      <form id="vz-cp" className="stack" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="c_current">{forced ? 'One-time password' : 'Current password'}</label>
          <input id="c_current" name="current" type="password" autoComplete="current-password" required />
        </div>
        <div className="field">
          <label htmlFor="c_password">New password (10+ characters)</label>
          <input id="c_password" name="password" type="password" autoComplete="new-password" required />
        </div>
        <div className="field">
          <label htmlFor="c_again">New password again</label>
          <input id="c_again" name="again" type="password" autoComplete="new-password" required />
        </div>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
