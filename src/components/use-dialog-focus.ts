'use client';

import { useEffect, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Fokus keyboard untuk popover/dialog: saat terbuka, fokus pindah ke kontrol pertama di dalamnya; saat tertutup,
// fokus kembali ke elemen pemicu. trap=true (dialog modal) menahan Tab di dalam dialog.
export function useDialogFocus(open: boolean, ref: RefObject<HTMLElement | null>, trap = false) {
  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement as HTMLElement | null;
    const box = ref.current;
    box?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (!trap || e.key !== 'Tab' || !box) return;
      const els = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); if (trigger?.isConnected) trigger.focus(); };
  }, [open, ref, trap]);
}
