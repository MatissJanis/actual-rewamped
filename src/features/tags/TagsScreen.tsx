import type { TagEntity } from '@actual-app/core/types/models'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { mutate } from '../../data'
import { Button, Checkbox, ColumnHeader, EmptyState, Icon, Link, Menu, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Pane, Popover, PopoverTrigger, SearchField, Skeleton, Table, TableCell, TableHeader, TableRow, TextField, Tooltip, confirm, cx, toast } from '../../ui'
import { StatCard } from '../rules/StatCard'
import { TAG_COLOURS, isTagName, useTagCounts, useTags } from './data'
import sticky from '../rules/list.module.css'
import styles from './TagsScreen.module.css'

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const tint = (color?: string | null) => (color ? ({ '--tag': color } as CSSProperties) : undefined)
const transactionsOf = (tag: string) => `/accounts?filters=${encodeURIComponent(JSON.stringify([{ field: 'notes', op: 'hasTags', value: `#${tag}` }]))}`

/** Swatches in the app's hues, any other colour through the system picker, or none (the tag takes the section colour). */
function ColourPicker({ value, onChange }: { value: string | null; onChange: (color: string | null) => void }) {
  const current = value?.toLowerCase()
  return (
    <div className={styles.picker}>
      <div className={styles.swatches} role="group" aria-label="Colour">
        {TAG_COLOURS.map((c) => (
          <button key={c.value} type="button" aria-label={c.name} aria-pressed={current === c.value.toLowerCase()} className={styles.swatch} style={tint(c.value)} onClick={() => onChange(c.value)}><Icon name="check" size={14} /></button>
        ))}
      </div>
      <div className={styles.pickerFoot}>
        <label className={styles.custom}>
          <input type="color" aria-label="Custom colour" value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : TAG_COLOURS[7].value} onChange={(e) => onChange(e.target.value)} />
          Custom
        </label>
        <Button variant="quiet" size="sm" isDisabled={!value} onPress={() => onChange(null)}>No colour</Button>
      </div>
    </div>
  )
}

function NewTag() {
  const [tag, setTag] = useState('')
  const [color, setColor] = useState<string | null>(TAG_COLOURS[7].value)
  const [description, setDescription] = useState('')
  const name = tag.trim().replace(/^#/, '')
  const invalid = name !== '' && !isTagName(name)
  return (
    <PopoverTrigger>
      <Button variant="onColor"><Icon name="plus" size={16} />New tag</Button>
      <Popover aria-label="New tag" placement="bottom end">
        {(close) => (
          <form
            className={styles.create}
            onSubmit={(e) => {
              e.preventDefault()
              if (!name || invalid) return
              void mutate('tags-create', { tag: name, color, description: description.trim() || null }).then(() => toast(`Added #${name}`), () => {})
              setTag('')
              setDescription('')
              close()
            }}
          >
            <div className={styles.preview}><span className={styles.tag} style={tint(color)}>#{name || 'tag'}</span></div>
            <TextField autoFocus label="Name" placeholder="holiday" value={tag} onChange={setTag} isInvalid={invalid} errorMessage="No spaces or # in a tag name" />
            <TextField label="Description" placeholder="Optional" value={description} onChange={setDescription} />
            <ColourPicker value={color} onChange={setColor} />
            <Button type="submit" variant="accent" isDisabled={!name || invalid}>Add tag</Button>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

/** Text you edit where it sits: Enter or leaving saves, Esc restores. If saving fails the old text comes back. */
function InlineText({ value, onSave, label, placeholder, className }: { value: string; onSave: (text: string) => Promise<unknown>; label: string; placeholder?: string; className?: string }) {
  return (
    <input
      key={value}
      className={cx(styles.inline, className)}
      aria-label={label}
      placeholder={placeholder}
      defaultValue={value}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = value
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const input = e.currentTarget
        const text = input.value.trim()
        if (text === value) return void (input.value = value)
        onSave(text).catch(() => (input.value = value))
      }}
    />
  )
}

export function TagsScreen() {
  const { data: tags } = useTags()
  const { data: counts } = useTagCounts()
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [finding, setFinding] = useState(false)

  const needle = norm(search.trim().replace(/^#/, ''))
  const shown = (tags ?? []).filter((t) => !needle || norm(`${t.tag} ${t.description ?? ''}`).includes(needle))
  const picked = shown.filter((t) => selected.has(t.id))
  const toggle = (id: string) => setSelected((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]))
  const used = counts ? (tags ?? []).filter((t) => counts.get(t.tag)).length : 0

  async function remove(targets: TagEntity[]) {
    const ok = await confirm({
      title: targets.length === 1 ? `Delete #${targets[0].tag}?` : `Delete ${targets.length} tags?`,
      body: 'Notes keep their #words; they just lose the colour and description.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    await mutate('tags-delete-all', targets.map((t) => t.id))
    setSelected(new Set())
    toast(targets.length === 1 ? `Deleted #${targets[0].tag}` : `${targets.length} tags deleted`)
  }

  async function discover() {
    setFinding(true)
    try {
      const before = tags?.length ?? 0
      const all = await mutate('tags-discover')
      const found = all.length - before
      toast(found > 0 ? `Found ${plural(found, 'new tag')} in your notes` : 'No new tags in your notes')
    } catch {
      // mutate already showed the error
    } finally {
      setFinding(false)
    }
  }

  // the engine validates the name (no spaces or #, no duplicates) and its message reaches the toast
  const rename = (t: TagEntity, text: string) => mutate('tags-rename', { id: t.id, tag: text.replace(/^#/, '') })

  return (
    <>
      <PageHeader kicker="Labels" title="Tags" hero={<StatCard palette={4} label="Tags" value={tags?.length ?? 0} foot={counts ? `${used} in use` : ''} action={<NewTag />} />}>
        Write a #word in a transaction's notes and it becomes a tag. Give each one a colour and a description so it stands out everywhere.
      </PageHeader>
      <Pane main>
        <div className={styles.toolbar}>
          <SearchField aria-label="Search tags" placeholder="Search tags" value={search} onChange={setSearch} />
          <span className={styles.spacer} />
          {picked.length > 0 ? <Button variant="danger" onPress={() => void remove(picked).catch(() => {})}><Icon name="trash" size={16} />Delete {plural(picked.length, 'tag')}</Button>
            : <Tooltip label="Adds every #word already in your notes"><Button isPending={finding} onPress={() => void discover()}><Icon name="search" size={16} />Find tags in notes</Button></Tooltip>}
        </div>
        {!tags ? (
          <div className={styles.loading}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={34} />)}</div>
        ) : !shown.length ? (
          <EmptyState icon="tags" title={tags.length ? 'No tags match' : 'No tags yet'} action={!tags.length && <Button variant="accent" isPending={finding} onPress={() => void discover()}>Find tags in notes</Button>}>
            {tags.length ? 'Try a shorter search.' : 'Write #holiday or #work in a transaction’s notes, then give the tag a colour here. Already have some? Collect them from your notes.'}
          </EmptyState>
        ) : (
          <Table aria-label="Tags" columns="24px minmax(140px, 0.7fr) minmax(0, 1.5fr) 150px 36px" className={cx(styles.table, sticky.sticky)}>
            <TableHeader>
              <ColumnHeader><Checkbox aria-label="Select all tags" isSelected={picked.length === shown.length} isIndeterminate={picked.length > 0 && picked.length < shown.length} onChange={(on) => setSelected(new Set(on ? shown.map((t) => t.id) : []))} /></ColumnHeader>
              <ColumnHeader>Tag</ColumnHeader>
              <ColumnHeader>Description</ColumnHeader>
              <ColumnHeader>Used in</ColumnHeader>
              <ColumnHeader />
            </TableHeader>
            {shown.map((t) => {
              const count = counts?.get(t.tag) ?? 0
              return (
                <TableRow key={t.id} selected={selected.has(t.id)} className={cx(t.hidden && styles.hidden)}>
                  <TableCell className={styles.open}><Checkbox aria-label={`Select ${t.tag}`} isSelected={selected.has(t.id)} onChange={() => toggle(t.id)} /></TableCell>
                  <TableCell className={styles.open}>
                    <span className={styles.tag} style={tint(t.color)}>
                      <PopoverTrigger>
                        <Button variant="quiet" iconOnly aria-label={`Colour of ${t.tag}`} className={styles.dot} />
                        <Popover aria-label={`Colour of ${t.tag}`} placement="bottom start">
                          <ColourPicker value={t.color ?? null} onChange={(color) => void mutate('tags-update', { id: t.id, color }).catch(() => {})} />
                        </Popover>
                      </PopoverTrigger>
                      <span aria-hidden="true">#</span>
                      <InlineText className={styles.tagName} label={`Name of ${t.tag}`} value={t.tag} onSave={(text) => rename(t, text)} />
                    </span>
                    {t.hidden && <i className={styles.badge}>Hidden</i>}
                  </TableCell>
                  <TableCell muted className={styles.open}>
                    <InlineText className={styles.description} label={`Description of ${t.tag}`} placeholder="Add a description" value={t.description ?? ''} onSave={(description) => mutate('tags-update', { id: t.id, description: description || null })} />
                  </TableCell>
                  <TableCell className={styles.open}>
                    {count > 0 ? <Link to={transactionsOf(t.tag)} className={styles.used}>{plural(count, 'transaction')}</Link> : <span className={styles.unused}>{counts ? 'Not used yet' : ''}</span>}
                  </TableCell>
                  <TableCell className={styles.open}>
                    <MenuTrigger>
                      <Button variant="quiet" size="sm" iconOnly aria-label={`More for ${t.tag}`}><Icon name="more" size={16} /></Button>
                      <Menu placement="bottom end">
                        <MenuItem icon="accounts" href={transactionsOf(t.tag)}>Show transactions</MenuItem>
                        <MenuItem icon="eye" onAction={() => void mutate(t.hidden ? 'tags-unhide-all' : 'tags-hide-all', [t.id]).catch(() => {})}>{t.hidden ? 'Show in suggestions' : 'Hide from suggestions'}</MenuItem>
                        <MenuSeparator />
                        <MenuItem icon="trash" danger onAction={() => void remove([t]).catch(() => {})}>Delete</MenuItem>
                      </Menu>
                    </MenuTrigger>
                  </TableCell>
                </TableRow>
              )
            })}
          </Table>
        )}
      </Pane>
    </>
  )
}
