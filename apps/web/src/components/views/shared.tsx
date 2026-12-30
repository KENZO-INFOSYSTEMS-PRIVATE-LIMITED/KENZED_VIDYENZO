'use client';
import React from 'react';

export function Panel({ title, cls = '', children }: { title: string; cls?: string; children: React.ReactNode }) {
  return (
    <section className={`panel ${cls}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function ListOr<T>({
  rows,
  empty,
  render,
}: {
  rows: T[];
  empty: string;
  render: (row: T, idx: number) => React.ReactNode;
}) {
  if (!rows.length) return <p className="nil">{empty}</p>;
  return <ul className="list">{rows.map((r, i) => render(r, i))}</ul>;
}

export function SimpleGrid({
  heads,
  rows,
  empty = 'Nothing to show yet.',
}: {
  heads: string[];
  rows: React.ReactNode[][];
  empty?: string;
}) {
  return (
    <div className="scroll">
      <table className="plain">
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i} className={h[0] === '#' ? 'r' : undefined}>
                {h.replace(/^#/, '')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td
                    key={ci}
                    data-l={heads[ci].replace(/^#/, '')}
                    className={`${heads[ci][0] === '#' ? 'r' : ''}${ci ? '' : ' main'}`}
                  >
                    {c}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr className="empty">
              <td colSpan={heads.length}>{empty}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
