'use client';
import React, { createContext, useCallback, useContext, useState } from 'react';

interface ToastItem {
  id: number;
  msg: string;
  bad?: boolean;
}

const ToastContext = createContext<(msg: string, bad?: boolean) => void>(() => {});

let nextId = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((msg: string, bad?: boolean) => {
    const id = nextId++;
    setItems(prev => [...prev, { id, msg, bad }]);
    setTimeout(() => {
      setItems(prev => prev.filter(t => t.id !== id));
    }, bad ? 7000 : 4000);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div id="toasts" role="status" aria-live="polite">
        {items.map(t => (
          <div key={t.id} className={'toast' + (t.bad ? ' bad' : '')}>
            {t.msg}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
