import React, { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  onClose: () => void;
  labelledBy?: string;
  overlayClassName?: string;
  closeOnBackdrop?: boolean;
  children: React.ReactNode;
}

/**
 * Overlay dialog with the behaviors each ad-hoc modal kept forgetting: Escape
 * closes, Tab stays inside, focus lands in the dialog on open and returns to
 * the opener on close, and body scroll is locked while it is up.
 */
export function Modal({
  onClose,
  labelledBy,
  overlayClassName = 'fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4',
  closeOnBackdrop = true,
  children,
}: ModalProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const restoreTo = useRef<HTMLElement | null>(null);
  // Latest onClose without re-running the mount effect when the parent re-renders.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    restoreTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (overlayRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? overlayRef.current)?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !overlayRef.current) return;
      const nodes = [...overlayRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (n) => n.offsetParent !== null,
      );
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const inside = overlayRef.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      restoreTo.current?.focus();
    };
  }, []);

  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      className={`${overlayClassName} outline-none`}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      {children}
    </div>
  );
}
