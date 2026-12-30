'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { act, api, clearOptionsCache } from '@/lib/api';
import { isoDay, num } from '@/lib/format';
import type { BootEntity, BootPayload, EntityActionDef } from '@/lib/types';
import { ConfirmDialog, CredentialsDialog, Dialog } from './Dialog';
import { FieldValue } from './FieldValue';
import { ImportDialog } from './ImportDialog';
import { RecordFormDialog } from './RecordFormDialog';
import { useToast } from './ToastProvider';

const eligible = (a: EntityActionDef, r: Record<string, any>) =>
  !a.when || Object.entries(a.when).every(([k, v]) => v.includes(r[k] ?? null));

export const canEditRow = (boot: BootPayload, e: BootEntity, r: Record<string, any>) =>
  e.edit && (!e.ownerEdit || r.owner_id === boot.user.id) && (!e.editWhen || Object.entries(e.editWhen).every(([k, v]) => v.includes(r[k])));

export function useRecordDialogs(boot: BootPayload, entity: BootEntity, onDone: () => void) {
  const toast = useToast();
  const [detailRow, setDetailRow] = useState<Record<string, any> | null>(null);
  const [editState, setEditState] = useState<{ row: Record<string, any> | null; fields: any[]; init: Record<string, any> } | null>(null);
  const [actionForm, setActionForm] = useState<{ action: EntityActionDef; row: Record<string, any> } | null>(null);
  const [confirmState, setConfirmState] = useState<{ msg: string; label: string; run: () => Promise<void> } | null>(null);
  const [creds, setCreds] = useState<{ username: string; password: string } | null>(null);
  const [facts, setFacts] = useState<{ title: string; facts: Array<[string, any]> } | null>(null);

  const openEdit = useCallback(
    (r: Record<string, any> | null) => {
      const allow = r ? entity.editFields : entity.createFields;
      const fields = entity.fields.filter(f => !f.ro && (!allow || allow.includes(f.name)));
      const init =
        r ||
        Object.fromEntries([
          ...fields.filter(f => f.type === 'select' && !f.req).map(f => [f.name, f.opts?.[0] || '']),
          ...fields.filter(f => f.type === 'date' && f.req && /^(date|visited_on|held_on|from_date|received_on)$/.test(f.name)).map(f => [f.name, isoDay(new Date())]),
        ]);
      setEditState({ row: r, fields, init });
    },
    [entity],
  );

  const executeAction = useCallback(
    async (a: EntityActionDef, r: Record<string, any>, body: Record<string, any>) => {
      try {
        const x = await act(a.name!, { id: r.id, ...body });
        clearOptionsCache();
        if (x.facts) {
          setFacts({ title: x.title, facts: x.facts });
          return;
        }
        if (x.message) toast(x.message);
        if (x.credentials) setCreds(x.credentials);
        if (x.print) window.open(x.print, '_blank');
        onDone();
      } catch (e: any) {
        toast(e.message, true);
      }
    },
    [toast, onDone],
  );

  const runAction = useCallback(
    (a: EntityActionDef, r: Record<string, any>) => {
      if (a.print) {
        window.open(`/print/${a.print}/${r.id}`, '_blank');
        return;
      }
      if (a.download) {
        window.location.href = '/files/' + r.id;
        return;
      }
      if (a.form) {
        setActionForm({ action: a, row: r });
        return;
      }
      if (a.confirm) {
        setConfirmState({
          msg: a.confirm,
          label: a.label,
          run: () => executeAction(a, r, {}),
        });
        return;
      }
      executeAction(a, r, {});
    },
    [executeAction],
  );

  const dialogs = (
    <>
      {detailRow && (
        <Dialog
          title={detailRow._label || entity.label}
          onClose={() => setDetailRow(null)}
          footer={
            <>
              {entity.del && (!entity.ownerEdit || detailRow.owner_id === boot.user.id) && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    const r = detailRow;
                    setDetailRow(null);
                    setConfirmState({
                      msg: `Delete "${r._label}"? This cannot be undone.`,
                      label: 'Delete',
                      run: async () => {
                        await api(`e/${entity.key}/${r.id}`, { method: 'DELETE' });
                        clearOptionsCache(entity.key);
                        toast('Deleted.');
                        onDone();
                      },
                    });
                  }}
                >
                  Delete
                </button>
              )}
              <span className="gap" />
              {entity.actions
                .filter(a => eligible(a, detailRow))
                .map((a, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      const r = detailRow;
                      setDetailRow(null);
                      runAction(a, r);
                    }}
                  >
                    {a.label}
                  </button>
                ))}
              {canEditRow(boot, entity, detailRow) && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const r = detailRow;
                    setDetailRow(null);
                    openEdit(r);
                  }}
                >
                  Edit
                </button>
              )}
            </>
          }
        >
          <dl className="facts">
            {entity.fields.map(f => (
              <div key={f.name} className={f.type === 'long' ? 'wide' : ''}>
                <dt>{f.label}</dt>
                <dd>
                  <FieldValue f={f} r={detailRow} roles={boot.roles} />
                </dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}

      {editState && (
        <RecordFormDialog
          title={editState.row ? `Edit ${editState.row._label}` : `Add to ${entity.label.toLowerCase()}`}
          fields={editState.fields}
          initialValues={editState.init}
          roles={boot.roles}
          onClose={() => setEditState(null)}
          onSubmit={async body => {
            await api(`e/${entity.key}${editState.row ? '/' + editState.row.id : ''}`, {
              method: editState.row ? 'PUT' : 'POST',
              body,
            });
            clearOptionsCache(entity.key);
            toast('Saved.');
            onDone();
          }}
        />
      )}

      {actionForm && (
        <RecordFormDialog
          title={`${actionForm.action.label}: ${actionForm.row._label}`}
          fields={actionForm.action.form!}
          initialValues={actionForm.action.name === 'fees.pay' ? { amount: actionForm.row.balance, mode: 'UPI' } : {}}
          roles={boot.roles}
          submitLabel={actionForm.action.label}
          onClose={() => setActionForm(null)}
          onSubmit={body => executeAction(actionForm.action, actionForm.row, body)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          message={confirmState.msg}
          confirmLabel={confirmState.label}
          onCancel={() => setConfirmState(null)}
          onConfirm={async () => {
            const fn = confirmState.run;
            setConfirmState(null);
            try {
              await fn();
            } catch (e: any) {
              toast(e.message, true);
            }
          }}
        />
      )}

      {creds && <CredentialsDialog username={creds.username} password={creds.password} onClose={() => setCreds(null)} />}

      {facts && (
        <Dialog title={facts.title} onClose={() => setFacts(null)}>
          <dl className="facts">
            {facts.facts.map(([k, v], i) => (
              <div key={i}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
    </>
  );

  return { openDetail: setDetailRow, openEdit, runAction, dialogs };
}

export function RecordTable({
  boot,
  entityKey,
  params,
}: {
  boot: BootPayload;
  entityKey: string;
  params: URLSearchParams;
}) {
  const toast = useToast();
  const e = boot.entities[entityKey];
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [sort, setSort] = useState('');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [filters, setFilters] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const [k, v] of params.entries()) {
      if (e.fields.some(f => f.name === k)) init[k] = v;
    }
    return init;
  });
  const [rows, setRows] = useState<Array<Record<string, any>>>([]);
  const [total, setTotal] = useState(0);
  const [size, setSize] = useState(25);
  const [reloadTick, setReloadTick] = useState(0);
  const [showImport, setShowImport] = useState(false);
  const turnRef = useRef(0);

  const triggerReload = useCallback(() => setReloadTick(t => t + 1), []);
  const { openDetail, openEdit, runAction, dialogs } = useRecordDialogs(boot, e, triggerReload);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const qs = () =>
    new URLSearchParams({
      q: debouncedQ,
      page: String(page),
      sort,
      dir,
      ...Object.fromEntries(Object.entries(filters).filter(x => x[1]).map(([k, v]) => ['f_' + k, v])),
    }).toString();

  useEffect(() => {
    const me = ++turnRef.current;
    api<{ rows: any[]; total: number; size: number }>(`e/${entityKey}?${qs()}`)
      .then(d => {
        if (me !== turnRef.current) return;
        setRows(d.rows);
        setTotal(d.total);
        setSize(d.size);
      })
      .catch(err => toast(err.message, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityKey, debouncedQ, page, sort, dir, filters, reloadTick]);

  const cols = e.fields.filter(f => f.type !== 'long' && f.type !== 'file').slice(0, 7);
  const stf = e.fields.find(f => ['status', 'days'].includes(f.name));
  if (stf && !cols.includes(stf)) cols[cols.length - 1] = stf;
  const selectFilters = e.fields.filter(f => f.type === 'select').slice(0, 3);
  const acts = e.actions.filter(a => a.name || a.self);
  const pages = Math.ceil(total / size) || 1;

  return (
    <>
      <div className="tools">
        <input
          type="search"
          placeholder={`Search ${e.label.toLowerCase()}`}
          aria-label={`Search ${e.label.toLowerCase()}`}
          value={q}
          onChange={ev => setQ(ev.target.value)}
        />
        {selectFilters.map(f => (
          <select
            key={f.name}
            aria-label={f.label}
            value={filters[f.name] || ''}
            onChange={ev => {
              setFilters(prev => ({ ...prev, [f.name]: ev.target.value }));
              setPage(1);
            }}
          >
            <option value="">{f.label}: all</option>
            {f.opts?.map(o => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ))}
        <span className="gap" />
        {!e.selfOnly && (
          <button
            type="button"
            onClick={() => {
              window.location.href = `/api/e/${entityKey}.csv?${qs()}`;
            }}
          >
            Export
          </button>
        )}
        {e.import && (
          <button type="button" onClick={() => setShowImport(true)}>
            Import
          </button>
        )}
        {e.create && (
          <button type="button" className="primary" onClick={() => openEdit(null)}>
            {e.selfOnly ? 'New request' : 'Add new'}
          </button>
        )}
      </div>

      <div className="scroll">
        <table>
          <thead>
            <tr>
              {cols.map(f => (
                <th
                  key={f.name}
                  className={/num|money/.test(f.type) ? 'r' : undefined}
                  aria-sort={sort === f.name ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDir(sort === f.name && dir === 'asc' ? 'desc' : 'asc');
                      setSort(f.name);
                    }}
                  >
                    {f.label}
                  </button>
                </th>
              ))}
              <th>
                <span className="sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r, i) => {
                const a = acts.find(actItem => eligible(actItem, r));
                return (
                  <tr
                    key={r.id ?? i}
                    data-i={i}
                    tabIndex={0}
                    onClick={ev => {
                      if ((ev.target as HTMLElement).closest('a,button')) return;
                      openDetail(r);
                    }}
                    onKeyDown={ev => {
                      if (ev.key === 'Enter' && ev.target === ev.currentTarget) openDetail(r);
                    }}
                  >
                    {cols.map((f, j) => (
                      <td
                        key={f.name}
                        data-l={f.label}
                        className={`${/num|money/.test(f.type) ? 'r' : ''}${j ? '' : ' main'}${/_no$|date|_on$|serial|day/.test(f.name) ? ' nb' : ''}`}
                      >
                        <FieldValue f={f} r={r} roles={boot.roles} />
                      </td>
                    ))}
                    <td className="act">
                      {a && (
                        <button type="button" className="small" onClick={() => runAction(a, r)}>
                          {a.label}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr className="empty">
                <td colSpan={cols.length + 1}>
                  {debouncedQ || Object.values(filters).some(Boolean)
                    ? 'Nothing matches this search.'
                    : e.create
                      ? 'Nothing here yet. Add the first one with the button above.'
                      : 'Nothing here yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <span>
          {num(total)} {total === 1 ? 'record' : 'records'}
        </span>
        {pages > 1 && (
          <>
            <button type="button" disabled={page < 2} onClick={() => setPage(p => p - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button type="button" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>
              Next
            </button>
          </>
        )}
      </div>

      {showImport && <ImportDialog entity={e} onDone={triggerReload} onClose={() => setShowImport(false)} />}
      {dialogs}
    </>
  );
}
