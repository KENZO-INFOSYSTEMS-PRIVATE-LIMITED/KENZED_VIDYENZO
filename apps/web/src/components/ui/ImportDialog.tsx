'use client';
import React, { useState } from 'react';
import { api, clearOptionsCache } from '@/lib/api';
import { parseCsv } from '@/lib/format';
import type { BootEntity } from '@/lib/types';
import { Dialog } from './Dialog';
import { useToast } from './ToastProvider';

export function ImportDialog({
  entity,
  onDone,
  onClose,
}: {
  entity: BootEntity;
  onDone: () => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const fields = entity.fields.filter(f => !f.ro && f.type !== 'file');
  const templateUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(fields.map(x => x.label).join(','))}`;

  const handleImport = async () => {
    setError('');
    if (!file) {
      setError('Choose a file first.');
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ message: string }>(`e/${entity.key}/import`, {
        method: 'POST',
        body: { rows: parseCsv(await file.text()) },
      });
      clearOptionsCache();
      toast(r.message);
      onClose();
      onDone();
    } catch (e: any) {
      setError(e.message || 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Import ${entity.label.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={handleImport} disabled={busy}>
            Import
          </button>
        </>
      }
    >
      <p>
        Choose a CSV file whose first row holds these column names. Dates use YYYY-MM-DD. Linked records are matched by code, roll number or name. If any row has a problem, nothing is imported.
      </p>
      <p className="cols">
        {fields.map(x => (
          <React.Fragment key={x.name}>
            <code>
              {x.label}
              {x.req ? ' *' : ''}
            </code>{' '}
          </React.Fragment>
        ))}
      </p>
      <p>
        <a download={`${entity.key}-template.csv`} href={templateUrl}>
          Download a blank template
        </a>
      </p>
      <input type="file" accept=".csv" aria-label="CSV file" onChange={e => setFile(e.target.files?.[0] || null)} />
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
