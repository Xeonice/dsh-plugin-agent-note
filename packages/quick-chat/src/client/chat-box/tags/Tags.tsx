/** What goes with the message, in one line above the text, or in the line with it when it is only one thing. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconCloseOutlineRegular, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Offer } from '../../../shared-with-plugins/client/setting.ts'
import type { Enclosure } from '../../../shared-with-plugins/client/subject.ts'
import { FILE } from '../icons.tsx'
import type { ChatTranslate } from '../words.ts'
import { fitIn, type Fit } from './fit.ts'
import { Listing } from './Listing.tsx'
import { countOf, tagsIn, type Sorted } from './sorted.ts'

/** What stands for the files that are not named. */
const FILES = 'files'
/** The pointer goes from a tag to its list past what is between them. */
const LINGER_MS = 180
const LISTING = '.quick-chat-listing'
/** What the list opens over: dsh's field, or what stands in for that. */
const FRAME = '[data-composer-card], .quick-chat-plain'

interface TagsProps {
  readonly sorted: Sorted
  /** What could go along too. */
  readonly offer: Offer | undefined
  /** While a message is on its way. */
  readonly disabled: boolean
  readonly onDrop: (enclosures: readonly Enclosure[]) => void
  readonly t: ChatTranslate
}

export function Tags(props: TagsProps) {
  const { sorted, offer } = props
  const count = tagsIn(sorted)
  if (count + (offer === undefined ? 0 : 1) === 0) return null
  return count > 1 ? <Row {...props} /> : <Lead {...props} />
}

/** Finds the text of dsh's field, which goes on around what stands at its beginning. */
const textIn = (mark: Element): Element | undefined => mark.closest('[data-composer-card]')?.querySelector('[data-input-scroll] [data-composer-input]')?.parentElement ?? undefined

function Lead({ sorted: { named, groups }, offer, disabled, onDrop, t }: TagsProps) {
  const mark = useRef<HTMLElement>(null)
  const [host, setHost] = useState<HTMLElement>()
  useLayoutEffect(() => {
    const text = mark.current === null ? undefined : textIn(mark.current)
    if (text === undefined) return
    const host = document.createElement('span')
    host.className = 'quick-chat-lead'
    text.prepend(host)
    setHost(host)
    // What the empty field says stands behind it.
    const sizes = new ResizeObserver(() => { (text as HTMLElement).style.setProperty('--quick-chat-lead', `${host.offsetWidth}px`) })
    sizes.observe(host)
    return () => {
      sizes.disconnect()
      ;(text as HTMLElement).style.removeProperty('--quick-chat-lead')
      host.remove()
      setHost(undefined)
    }
  }, [])
  const [one] = [...named, ...groups.flatMap(({ items }) => items.length === 1 ? items : [])]
  const tag = one !== undefined ? <Tag enclosure={one} disabled={disabled} onDrop={onDrop} t={t} />
    : groups.length > 0 ? <Counted id={groups[0]!.kind.id} icon={groups[0]!.kind.icon} label={groups[0]!.kind.all(countOf(groups[0]!.items))} items={groups[0]!.items} disabled={disabled} onDrop={onDrop} t={t} />
    : <Offered offer={offer!} disabled={disabled} t={t} />
  return <span ref={mark} className="quick-chat-lead" data-away={host !== undefined || undefined}>{host === undefined ? tag : createPortal(tag, host)}</span>
}

function Row({ sorted, offer, disabled, onDrop, t }: TagsProps) {
  const { named, groups } = sorted
  const row = useRef<HTMLDivElement>(null)
  const sizes = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<Fit & { readonly hasOffer: boolean }>({ shown: named.length, isPlain: false, hasOffer: false })
  const rest = groups.map(({ kind, items }) => items.length === 1 ? { id: kind.id, one: items[0]! } : { id: kind.id, icon: kind.icon, label: kind.all(countOf(items)), items })
  const [more, all] = [(count: string): string => t('box.moreFiles', { count }), t('box.files', { count: countOf(named) })]
  // The names are as wide as their letters, so they are drawn once out of sight.
  useLayoutEffect(() => {
    const look = (): void => {
      const [room, widths] = [row.current!.clientWidth, [...sizes.current!.children].map(element => element.getBoundingClientRect().width)]
      // The page is out of sight.
      if (room === 0) return
      const [names, others] = [widths.slice(0, named.length), widths.slice(named.length + 2, named.length + 2 + rest.length)]
      const all = { named: names, more: widths[named.length]!, all: widths[named.length + 1]!, rest: others }
      const next = fitIn(room, all)
      const hasOffer = offer !== undefined && next.shown === named.length && fitIn(room, { ...all, rest: [...others, widths.at(-1)!] }).shown === named.length
      setFit(fit => fit.shown === next.shown && fit.isPlain === next.isPlain && fit.hasOffer === hasOffer ? fit : { ...next, hasOffer })
    }
    look()
    const observer = new ResizeObserver(look)
    observer.observe(row.current!)
    observer.observe(sizes.current!)
    return () => { observer.disconnect() }
  }, [named.length, rest.length, offer === undefined])
  const shown = Math.min(fit.shown, named.length)
  const left = named.slice(shown)
  const props = { disabled, onDrop, t }
  return (
    <div className="quick-chat-tags" role="group" aria-label={t('box.enclosed')} data-plain={fit.isPlain || undefined}>
      <div ref={row}>
        {named.slice(0, shown).map(enclosure => <Tag key={enclosure.id} enclosure={enclosure} {...props} />)}
        {left.length > 0 && <Counted id={FILES} icon={shown === 0 ? FILE : undefined} label={shown === 0 ? all : more(countOf(left))} title={shown === 0 ? all : t('box.moreOf', { count: countOf(left) })} items={left} {...props} />}
        {rest.map(({ id, one, icon, label, items }) => one !== undefined ? <Tag key={id} enclosure={one} {...props} /> : <Counted key={id} id={id} icon={icon} label={label!} items={items!} {...props} />)}
        {offer !== undefined && fit.hasOffer && <Offered offer={offer} disabled={disabled} t={t} />}
      </div>
      <div ref={sizes} aria-hidden inert>
        {named.map(enclosure => <Tag key={enclosure.id} enclosure={enclosure} {...props} />)}
        <span className="quick-chat-tag"><Face label={more(countOf(named))} /></span>
        <span className="quick-chat-tag"><Face icon={FILE} label={all} /></span>
        {rest.map(({ id, one, icon, label }) => one !== undefined ? <Tag key={id} enclosure={one} {...props} /> : <span key={id} className="quick-chat-tag"><Face icon={icon} label={label!} /></span>)}
        {offer !== undefined && <Offered offer={offer} disabled t={t} />}
      </div>
    </div>
  )
}

/** The part of a tag that can be pressed. */
function Face({ icon, label, spot }: { icon?: ReactNode; label: string; spot?: string | undefined }) {
  return <button type="button" tabIndex={-1}>{icon}<span>{label}</span>{spot !== undefined && <b>{spot}</b>}</button>
}

/** One thing, by its name. */
function Tag({ enclosure, disabled, onDrop, t }: { readonly enclosure: Enclosure } & Pick<TagsProps, 'disabled' | 'onDrop' | 't'>) {
  const { kind, icon, label, spot, title = label, dropLabel, onPress } = enclosure
  const drop = dropLabel ?? t('box.drop')
  return (
    <span className="quick-chat-tag" data-marked={kind?.isMarked || undefined}>
      <button type="button" title={title} aria-disabled={onPress === undefined} onClick={onPress}>{icon}<span>{label}</span>{spot !== undefined && <b>{spot}</b>}</button>
      <button type="button" className="quick-chat-cross" title={drop} aria-label={`${drop}: ${[label, spot].filter(Boolean).join(' ')}`} disabled={disabled} onClick={() => { onDrop([enclosure]) }}><IconCloseOutlineRegular size={12} /></button>
    </span>
  )
}

/** What the user has in front of them, and which does not go along yet. */
function Offered({ offer: { icon, label, title, onPick }, disabled }: { offer: Offer } & Pick<TagsProps, 'disabled' | 't'>) {
  return <button type="button" className="quick-chat-tag quick-chat-offer" title={title ?? label} disabled={disabled} onClick={onPick}><IconPlusOutlineRegular size={12} />{icon}<span>{label}</span></button>
}

/** Several, by how many they are. They are listed when the user points at that, or presses it. */
function Counted({ id, icon, label, title, items, disabled, onDrop, t }: {
  id: string; icon: ReactNode; label: string; title?: string; items: readonly Enclosure[]
} & Pick<TagsProps, 'disabled' | 'onDrop' | 't'>) {
  /** Whether it stays when the pointer goes. */
  const [open, setOpen] = useState<'pointed' | 'pressed'>()
  const whole = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined)
  const list = useId()
  useEffect(() => () => { clearTimeout(leaving.current) }, [])
  useEffect(() => {
    if (open === undefined) return
    const leave = ({ target }: Event): void => { if (!(target instanceof Element) || !whole.current!.contains(target) && target.closest(LISTING) === null) setOpen(undefined) }
    document.addEventListener('pointerdown', leave, true)
    return () => { document.removeEventListener('pointerdown', leave, true) }
  }, [open])
  // The list is shorter then, and may not be under the pointer any more.
  const dropFrom = (gone: readonly Enclosure[]): void => {
    setOpen('pressed')
    onDrop(gone)
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || open === undefined) return
    // It is not for the box then.
    event.preventDefault()
    event.stopPropagation()
    setOpen(undefined)
    button.current?.focus()
  }
  return (
    <span
      ref={whole}
      className="quick-chat-tag"
      data-tag={id}
      data-marked={items[0]?.kind?.isMarked || undefined}
      onKeyDown={onKeyDown}
      onPointerEnter={({ pointerType }) => {
        clearTimeout(leaving.current)
        if (pointerType === 'mouse') setOpen(open => open ?? 'pointed')
      }}
      onPointerLeave={({ pointerType }) => {
        if (pointerType === 'mouse') leaving.current = setTimeout(() => { setOpen(open => open === 'pointed' ? undefined : open) }, LINGER_MS)
      }}
    >
      <button ref={button} type="button" title={open === undefined ? title ?? label : undefined} aria-expanded={open !== undefined} aria-controls={list} onClick={() => { setOpen(open => open === 'pressed' ? undefined : 'pressed') }}>{icon}<span>{label}</span></button>
      {open !== undefined && createPortal(<Listing id={list} tag={whole.current!} label={title ?? label} items={items} disabled={disabled} onDrop={dropFrom} onShown={() => { setOpen(undefined) }} t={t} />, whole.current!.closest(FRAME)!)}
    </span>
  )
}
