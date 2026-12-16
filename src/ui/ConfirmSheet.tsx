import { useEffect } from 'react';
import { Portal } from './Portal';

/**
 * Custom confirmation modal replacing native window.confirm() for consistent,
 * iOS-ready dialogs with keyboard Escape support.
 */
export function ConfirmSheet({
  title,
  message,
  confirmLabel = 'Leave',
  cancelLabel = 'Stay',
  onConfirm,
  onCancel,
}: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <Portal>
      <div className="sheet-backdrop" onClick={onCancel}>
        <section
          className="sheet room-menu confirm-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sheet-head">
            <h2>{title}</h2>
          </div>
          {message && <p className="note">{message}</p>}
          <button type="button" className="primary wr-leave-yes" onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button type="button" className="ghost" onClick={onCancel} autoFocus>
            {cancelLabel}
          </button>
        </section>
      </div>
    </Portal>
  );
}
