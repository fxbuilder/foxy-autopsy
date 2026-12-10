'use client';

import { useEffect, useEffectEvent } from 'react';
import type { RefObject } from 'react';

const dialogs: HTMLElement[] = [];
let previousOverflow = '';

export function useDialogInteraction(open: boolean, root: RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useEffectEvent(onClose);

  useEffect(() => {
    const dialog = root.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    if (!dialogs.length) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogs.push(dialog);

    const focusable = () => [...dialog.querySelectorAll<HTMLElement | SVGElement>(
      'a[href],button,input,select,textarea,[tabindex]',
    )].filter(target => target.tabIndex >= 0 && !target.matches(':disabled') && target.getClientRects().length > 0);
    const initial = dialog.querySelector<HTMLElement>('[data-initial-dialog-focus]') ?? focusable()[0] ?? dialog;
    initial.focus({ preventScroll: true });

    const handleKey = (event: KeyboardEvent) => {
      if (dialogs.at(-1) !== dialog || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Tab') {
        const candidates = focusable();
        const first = candidates[0];
        const last = candidates.at(-1);
        const active = document.activeElement;
        if (!first || !last || !candidates.some(target => target === active) || (event.shiftKey ? active === first : active === last)) {
          event.preventDefault();
          ((event.shiftKey ? last : first) ?? dialog).focus();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      const wasTop = dialogs.at(-1) === dialog;
      dialogs.splice(dialogs.indexOf(dialog), 1);
      if (!dialogs.length) document.body.style.overflow = previousOverflow;
      if (wasTop && (opener instanceof HTMLElement || opener instanceof SVGElement) && opener.isConnected) {
        const current = dialogs.at(-1);
        if (!current || current.contains(opener)) opener.focus({ preventScroll: true });
      }
    };
  }, [open, root]);
}
