'use client';
import React, { useState } from 'react';
import { uploadFile } from '@/lib/api';
import type { FieldDef } from '@/lib/types';
import { Dialog } from './Dialog';
import { FieldControl } from './FieldControl';

export function RecordFormDialog({
  title,
  fields,
  initialValues,
  roles,
  submitLabel = 'Save',
  onSubmit,
  onClose,
}: {
  title: string;
  fields: FieldDef[];
  initialValues: Record<string, any>;
  roles: Record<string, string>;
  submitLabel?: string;
  onSubmit: (values: Record<string, any>) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, any>>(() => ({ ...initialValues }));
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const handleChange = (name: string, val: any) => {
    setValues(prev => ({ ...prev, [name]: val }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload: Record<string, any> = {};
      for (const f of fields) {
        const val = values[f.name];
        if (f.type === 'bool') {
          payload[f.name] = !!val;
        } else if (f.type === 'file') {
          if (val instanceof File) {
            const up = await uploadFile(val);
            payload[f.name] = up.id;
          }
        } else if (val === '__INVALID__') {
          throw new Error(`${f.label}: choose an entry from the list.`);
        } else {
          payload[f.name] = val === '' || val === undefined ? null : val;
        }
      }
      await onSubmit(payload);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="vz-frm" className="primary" disabled={busy}>
            {submitLabel}
          </button>
        </>
      }
    >
      <form id="vz-frm" className="grid" onSubmit={handleSubmit}>
        {fields.map(f => (
          <FieldControl
            key={f.name}
            f={{ ...f, current: initialValues[f.name + '__label'] }}
            value={values[f.name]}
            roles={roles}
            onChange={handleChange}
          />
        ))}
        {error && (
          <p className="err wide" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
