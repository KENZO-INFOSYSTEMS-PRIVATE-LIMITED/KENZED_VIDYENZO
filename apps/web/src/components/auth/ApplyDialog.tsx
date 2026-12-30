'use client';
import React, { useState } from 'react';
import { api } from '@/lib/api';
import type { PublicInfo } from '@/lib/types';
import { Dialog } from '../ui/Dialog';

export function ApplyDialog({
  info,
  onSuccess,
  onClose,
}: {
  info: PublicInfo;
  onSuccess: (appNo: string) => void;
  onClose: () => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = Object.fromEntries(new FormData(e.currentTarget));
      const r = await api<{ app_no: string }>('public/apply', { method: 'POST', body });
      onSuccess(r.app_no);
    } catch (err: any) {
      setError(err.message || 'Could not submit application.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Apply to ${info.institute}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="vz-apply-form" className="primary" disabled={busy}>
            Submit application
          </button>
        </>
      }
    >
      <form id="vz-apply-form" className="grid" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="a_name">Full name<i> *</i></label>
          <input id="a_name" name="name" required />
        </div>
        <div className="field">
          <label htmlFor="a_email">Email<i> *</i></label>
          <input id="a_email" name="email" type="email" required />
        </div>
        <div className="field">
          <label htmlFor="a_phone">Phone<i> *</i></label>
          <input id="a_phone" name="phone" type="tel" required />
        </div>
        <div className="field">
          <label htmlFor="a_dob">Date of birth<i> *</i></label>
          <input id="a_dob" name="dob" type="date" required />
        </div>
        <div className="field">
          <label htmlFor="a_p">Program<i> *</i></label>
          <select id="a_p" name="program_id" required>
            <option value="">Choose…</option>
            {info.programs.map(p => (
              <option key={String(p.id)} value={String(p.id)}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="a_last_score">Previous score (%)</label>
          <input id="a_last_score" name="last_score" type="number" min={0} max={100} step="any" />
        </div>
        <div className="field">
          <label htmlFor="a_g">Gender</label>
          <select id="a_g" name="gender">
            <option value="">Choose…</option>
            {['Female', 'Male', 'Other', 'Prefer not to say'].map(x => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="a_c">Category</label>
          <select id="a_c" name="category">
            {['General', 'OBC', 'SC', 'ST', 'EWS'].map(x => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="a_guardian_name">Guardian name</label>
          <input id="a_guardian_name" name="guardian_name" />
        </div>
        <div className="field">
          <label htmlFor="a_password">Choose a password (10+ characters)<i> *</i></label>
          <input id="a_password" name="password" type="password" minLength={10} autoComplete="new-password" required />
        </div>
        <div className="field wide">
          <label htmlFor="a_ad">Address</label>
          <textarea id="a_ad" name="address" rows={2} />
        </div>
        {error && (
          <p className="err wide" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
