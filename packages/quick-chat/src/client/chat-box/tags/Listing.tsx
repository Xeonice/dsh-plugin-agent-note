/** All that a tag stands for, one below the other. It opens over the box. */
import { useLayoutEffect, useRef } from 'react'
import { IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Enclosure } from '../../../shared-with-plugins/client/subject.ts'
import type { ChatTranslate } from '../words.ts'

/** From the sides of the box. */
const EDGE = 7
/** From the field below it, and from what is above it. */
const GAP = 6
/** Its height is as it is in the style sheet, or what there is of it. */
const HIGHEST = 304

export function Listing({ id, tag, label, items, disabled, onDrop, onShown, t }: {
  id: string
  /** What it is the list of. */
  tag: Element
  label: string
  items: readonly Enclosure[]
  disabled: boolean
  onDrop: (enclosures: readonly Enclosure[]) => void
  /** The user has turned to one of them. */
  onShown: () => void
  t: ChatTranslate
}) {
  const list = useRef<HTMLDivElement>(null)
  // Right over its tag, as far as the box goes.
  useLayoutEffect(() => {
    const own = list.current!
    const [at, box] = [tag.getBoundingClientRect(), own.parentElement!.getBoundingClientRect()]
    // All of a conversation cuts off what goes beyond it.
    const above = own.closest('.quick-chat-box[data-open] .quick-chat-talk')?.getBoundingClientRect().top
    own.style.maxHeight = above === undefined ? '' : `${Math.min(HIGHEST, box.top - above - 2 * GAP)}px`
    own.style.left = `${Math.max(EDGE, Math.min(at.left - box.left, box.width - own.offsetWidth - EDGE))}px`
  })
  return (
    <div ref={list} id={id} className="quick-chat-listing" role="group" aria-label={label}>
      <p>
        <span>{label}</span>
        <button type="button" disabled={disabled} onClick={() => { onDrop(items) }}>{t('box.dropAll')}</button>
      </p>
      {items.map((enclosure) => {
        const { id, icon, label, spot, title, detail, dropLabel, onPress } = enclosure
        const drop = dropLabel ?? t('box.drop')
        const name = [label, spot].filter(Boolean).join(' ')
        return (
          <div key={id}>
            <button
              type="button"
              title={title}
              aria-disabled={onPress === undefined}
              onClick={onPress && (() => {
                onShown()
                onPress()
              })}
            >
              {enclosure.kind === undefined && icon}
              <span>{name}</span>
              {detail !== undefined && <em>{detail}</em>}
            </button>
            <button type="button" className="quick-chat-cross" title={drop} aria-label={`${drop}: ${name}`} disabled={disabled} onClick={() => { onDrop([enclosure]) }}><IconCloseOutlineRegular size={12} /></button>
          </div>
        )
      })}
    </div>
  )
}
