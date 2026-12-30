'use client';
import React, { useEffect, useRef } from 'react';

interface DialogProps {
  title: string;
  onClose?: () => void;
  locked?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function Dialog({ title, onClose, locked, footer, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open) el.showModal();
    const onCancel = (e: Event) => {
      if (locked) {
        e.preventDefault();
      } else {
        onClose?.();
      }
    };
    el.addEventListener('cancel', onCancel);
    return () => {
      el.removeEventListener('cancel', onCancel);
      if (el.open) el.close();
    };
  }, [locked, onClose]);

  return (
    <dialog
      ref={ref}
      onClick={e => {
        if (!locked && e.target === ref.current) onClose?.();
      }}
    >
      <div className="dlg">
        <header>
          <h2>{title}</h2>
          {!locked && (
            <button type="button" className="icon" onClick={onClose} aria-label="Close">
              ×
            </button>
          )}
        </header>
        <div className="dlg-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  message,
  confirmLabel = 'Continue',
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      title="Please confirm"
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p>{message}</p>
    </Dialog>
  );
}

export function CredentialsDialog({
  username,
  password,
  onClose,
}: {
  username: string;
  password: string;
  onClose: () => void;
}) {
  return (
    <Dialog
      title="Login details"
      onClose={onClose}
      footer={
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <p>Give these to the person now. The password is shown only once, and they will choose a new one when they sign in.</p>
      <dl className="facts">
        <div>
          <dt>Username</dt>
          <dd>
            <code>{username}</code>
          </dd>
        </div>
        <div>
          <dt>One-time password</dt>
          <dd>
            <code>{password}</code>
          </dd>
        </div>
      </dl>
    </Dialog>
  );
}
