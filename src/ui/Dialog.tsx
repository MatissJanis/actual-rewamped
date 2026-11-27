import { Dialog as AriaDialog, DialogTrigger, Heading, Modal, ModalOverlay } from 'react-aria-components'
import type { ModalOverlayProps } from 'react-aria-components'
import type { ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import styles from './Dialog.module.css'

/** Wrap a Button and a Dialog: pressing the button opens it. Or control the Dialog with `isOpen` / `onOpenChange`. */
export { DialogTrigger }

type Props = Pick<ModalOverlayProps, 'isOpen' | 'onOpenChange' | 'defaultOpen'> & {
  title: string
  /** Content, or a function that receives `close`. */
  children: ReactNode | ((close: () => void) => ReactNode)
  /** Max width in px. */
  width?: number
}

/** A modal. A last resort: reach for inline editing or a Popover first. Esc and a click outside close it. */
export function Dialog({ title, children, width = 480, ...rest }: Props) {
  return (
    <ModalOverlay {...rest} isDismissable className={styles.overlay}>
      <Modal className={styles.modal} style={{ maxWidth: width }}>
        <AriaDialog className={styles.dialog}>
          {({ close }) => (
            <>
              <header className={styles.head}>
                <Heading slot="title" className={styles.title}>{title}</Heading>
                <Button variant="quiet" iconOnly aria-label="Close" onPress={close}><Icon name="close" /></Button>
              </header>
              {typeof children === 'function' ? children(close) : children}
            </>
          )}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  )
}

/** Right-aligned row of buttons at the bottom of a Dialog. */
export function DialogActions({ children }: { children: ReactNode }) {
  return <footer className={styles.actions}>{children}</footer>
}
