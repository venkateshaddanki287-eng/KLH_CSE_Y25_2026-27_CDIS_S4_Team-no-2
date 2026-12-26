import { CheckCircle2, CircleAlert, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { Button } from './Button';

export function ToastViewport() {
  const toasts = useAppStore((state) => state.toasts);
  const dismiss = useAppStore((state) => state.dismissToast);
  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map(({ id, title, description, variant }) => {
        const Icon = variant === 'success' ? CheckCircle2 : CircleAlert;
        return (
          <div className={`toast toast-${variant ?? 'default'}`} key={id}>
            <Icon size={19} />
            <div><strong>{title}</strong>{description && <p>{description}</p>}</div>
            <Button variant="ghost" size="icon" aria-label="Dismiss message" onClick={() => dismiss(id)}><X size={16} /></Button>
          </div>
        );
      })}
    </div>
  );
}
