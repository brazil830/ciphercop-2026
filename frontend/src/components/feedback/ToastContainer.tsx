import { useToast } from "../../app/providers/ToastProvider";

export function ToastContainer() {
  const { toasts, dismiss } = useToast();
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="region" aria-label="Notifications" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          <div style={{ flex: 1 }}>
            <strong>{t.title}</strong>
            {t.message && <div className="muted small">{t.message}</div>}
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}
