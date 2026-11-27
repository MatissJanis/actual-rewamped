import { useEffect, useState } from 'react'
import type { Account } from '../../../data'
import { Icon, MenuItem, useGo } from '../../../ui'
import styles from './entry.module.css'
import { setPendingFile } from './flow'

/** Account menu row that opens the import screen. */
export const ImportMenuItem = ({ account }: { account: Account }) => (account.closed ? null : <MenuItem icon="upload" href={`/accounts/${account.id}/import`}>Import transactions</MenuItem>)

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')

/** While an account is on screen, a file dragged anywhere over the window can be dropped to import it into that account. */
export function ImportDropTarget({ account }: { account: Account }) {
  const go = useGo()
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (account.closed) return
    let depth = 0
    const enter = (e: DragEvent) => hasFiles(e) && (depth++, setOver(true))
    const leave = (e: DragEvent) => hasFiles(e) && --depth <= 0 && ((depth = 0), setOver(false))
    const dragover = (e: DragEvent) => hasFiles(e) && e.preventDefault()
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setOver(false)
      const file = e.dataTransfer?.files[0]
      if (!file) return
      setPendingFile(account.id, file)
      go(`/accounts/${account.id}/import`)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', dragover)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', dragover)
      window.removeEventListener('drop', drop)
    }
  }, [account.id, account.closed, go])
  return over ? <div className={styles.overlay} aria-hidden><div className={styles.card}><Icon name="upload" size={28} /><b>Drop to import into {account.name}</b><span>OFX, QFX, QIF, CAMT, CSV or TSV</span></div></div> : null
}
