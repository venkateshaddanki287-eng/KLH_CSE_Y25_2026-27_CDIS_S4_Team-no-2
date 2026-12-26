import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { useAppStore } from '@/store/useAppStore';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [previousErrorId] = useState(() => useAppStore.getState().toasts.at(-1)?.id);
  const lastToast = useAppStore((state) => state.toasts.at(-1));
  const error = lastToast?.variant === 'error' && lastToast.id !== previousErrorId ? lastToast.title : null;

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby={headingId} onCancel={(event) => {
      event.preventDefault();
      onClose();
    }}>
      <div className="dialog-header">
        <h2 id={headingId}>{title}</h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog"><X size={19} /></Button>
      </div>
      <div className="dialog-body">{children}{error && <p className="dialog-error" role="alert">{error}</p>}</div>
    </dialog>
  );
}

export function ConfirmDialog({ title, description, confirmLabel, onConfirm, onClose }: {
  title: string; description: string; confirmLabel: string; onConfirm: () => boolean; onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{description}</p>
      <div className="form-actions">
        <Button variant="outline" onClick={onClose} autoFocus>Cancel</Button>
        <Button variant="danger" onClick={() => { if (onConfirm()) onClose(); }}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}


