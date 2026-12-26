'use client';

import { Dialog } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import styles from './Modal.module.css';

/**
 * A dialog on Radix: focus is trapped inside, Escape and the overlay close it, and focus returns to the
 * control that opened it. Radix only restores focus to its own Trigger, so for dialogs opened from state
 * this remembers the focused element when it mounts: mount the Modal when opening it.
 */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  returnFocus,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** Where focus goes on close. Defaults to whatever had focus when the Modal mounted. */
  returnFocus?: HTMLElement | null;
  children: ReactNode;
}) {
  const [focused] = useState(() =>
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null),
  );
  const returnTo = returnFocus ?? focused;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.content}
          onCloseAutoFocus={(e) => {
            if (returnTo?.isConnected) {
              e.preventDefault();
              returnTo.focus();
            }
          }}
        >
          <Dialog.Title className={styles.title}>{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className={styles.description}>{description}</Dialog.Description>
          ) : (
            <Dialog.Description className="visually-hidden">{title}</Dialog.Description>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Right-aligned row of dialog buttons. */
export function ModalActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}
