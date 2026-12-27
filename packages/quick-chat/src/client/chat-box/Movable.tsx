/** The room in which the user can move the box about, and what has to come out from behind it. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { LOWEST, ROOM_FOR_LINE, ROOM_FOR_TITLE, placeAt, restOf, type Place, type PlaceStore } from '../../shared-with-plugins/client/place.ts'
import type { FindUnderneath } from '../../shared-with-plugins/client/subject.ts'
import type { ChatTranslate } from './words.ts'

/** A hand is not that steady. Less is no move. */
const LEAST_MOVE = 4
/** What an arrow key moves it by. That has to be enough to get away from the lower end. */
const STEP = 40
/** With less than this above the box, there cannot be a line that the text is scrolled to. */
const ROOM_AT_TOP = 20
/** What the user does. */
const DEEDS = ['pointerdown', 'keydown', 'input'] as const

const DIRECTIONS: Partial<Record<string, readonly [left: number, below: number]>> = {
  ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP],
}

/** The box can be held by all that is not there for something else. */
const NO_HANDLE = 'button:not(.quick-chat-grip), textarea, a, p, [data-input-scroll], [data-composer-overlay], .quick-chat-listing'
/** A conversation is to be read, and selected in. Around the field, there is only the box. */
const TALK = '.quick-chat-talk'
const FIELD = '[data-composer-card]'

/** What the user holds the box by. */
interface Hold {
  readonly pointer: number
  readonly x: number
  readonly y: number
  /** From there to the left and the lower edge of the box. */
  readonly left: number
  readonly below: number
  /** Where the box is by now, once it has moved. */
  at?: Place
}

interface Where {
  /** What is moved: the box, or a button that stands for it. */
  readonly box: RefObject<HTMLElement | null>
  readonly place: PlaceStore
  /** Undefined when nothing has to come out from behind the box. It can be let go of anywhere then. */
  readonly findUnderneath: FindUnderneath | undefined
}

/** @param hasFade - whether what is under the box fades out while that is at the lower end. */
export function Movable({ box, place, findUnderneath, hasFade, children }: Where & { hasFade: boolean; children: ReactNode }) {
  const kept = useSyncExternalStore(place.subscribe, place.getSnapshot)
  /** Where it is while the user moves it. */
  const [at, setAt] = useState<Place>()
  const { x, y } = at ?? kept
  const room = useRef<HTMLDivElement>(null)
  const hold = useRef<Hold>(undefined)
  /** Whether the box was moved by what it was held by last. */
  const hasMoved = useRef(false)

  // The first and the last line of what is under the box can be scrolled to where they are not behind it, and what the user
  // does there is not done behind it either.
  useLayoutEffect(() => {
    const [over, inside] = [room.current, box.current]
    const frame = over?.parentElement
    const under = frame ? findUnderneath?.(frame) : undefined
    if (over === null || inside === null || !frame || under === undefined) return
    const { scroller, contentTop } = under
    // Until the user goes on with something, the box is still about to be there, with all that belongs in it.
    let isPut = true
    const look = (): void => {
      const { offsetHeight: height, offsetTop: top } = inside
      // The page is out of sight, and comes back as it was.
      if (height === 0) return
      const below = over.clientHeight - top - height
      // An open box can take nearly all there is. Then the text goes on where there is more left of it.
      const isLow = below < ROOM_FOR_LINE && top >= below
      const behind = inside.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top
      const now = {
        box: isLow ? height + below : 0,
        over: !isLow && top < ROOM_AT_TOP ? behind : 0,
        end: isLow ? height + below + 56 : Math.min(Math.max(below - ROOM_FOR_LINE, 0), 80),
        start: !isLow && top < ROOM_FOR_TITLE ? behind + 16 : 0,
      }
      const [before, isAtStart] = [contentTop(), scroller.scrollTop === 0]
      for (const [name, value] of Object.entries(now)) frame.style.setProperty(`--quick-chat-${name}`, `${value}px`)
      const by = contentTop() - before
      // The text stays where it is, whatever the box does. Only when it is put over the beginning, that comes out from behind it.
      if (by !== 0 && !(isPut && isAtStart)) scroller.scrollTop += by
    }
    const goOn = (): void => { isPut = false }
    for (const deed of DEEDS) window.addEventListener(deed, goOn, true)
    const observer = new ResizeObserver(look)
    observer.observe(over)
    observer.observe(inside)
    look()
    // What is said about the last place stays until there is something else to say. Without it, the text would jump.
    return () => {
      observer.disconnect()
      for (const deed of DEEDS) window.removeEventListener(deed, goOn, true)
    }
  }, [box, findUnderneath, kept])
  useLayoutEffect(() => {
    const frame = room.current?.parentElement
    return () => { for (const name of ['box', 'over', 'end', 'start']) frame?.style.removeProperty(`--quick-chat-${name}`) }
  }, [])

  const isHandle = (target: EventTarget): target is Element =>
    // A menu of the box is somewhere else on the page, and what happens there gets here all the same.
    target instanceof Element && box.current?.contains(target) === true && (target === box.current || target.closest(NO_HANDLE) === null) && (target.closest(TALK) === null || target.closest(FIELD) !== null)
  const placeFor = (left: number, below: number): Place => placeAt(left, below, room.current!.getBoundingClientRect(), box.current!.getBoundingClientRect(), kept)
  const letGo = (): void => {
    const at = hold.current?.at
    hold.current = undefined
    if (at === undefined) return
    hasMoved.current = true
    place.put(findUnderneath === undefined ? at : restOf(at, room.current!.clientHeight))
    setAt(undefined)
  }
  const onPointerDown = ({ target, button, isPrimary, pointerId, clientX, clientY }: PointerEvent): void => {
    if (button !== 0 || !isPrimary || !isHandle(target)) return
    const { left, bottom } = box.current!.getBoundingClientRect()
    hold.current = { pointer: pointerId, x: clientX, y: clientY, left: clientX - left, below: bottom - clientY }
    hasMoved.current = false
    // Other parts of the box may go while it is held by them. The grip stays, and has to know about a double click.
    const held = target.matches('.quick-chat-grip') ? target : box.current!
    held.setPointerCapture(pointerId)
  }
  const onPointerMove = ({ pointerId, clientX, clientY }: PointerEvent): void => {
    const { current } = hold
    if (current?.pointer !== pointerId) return
    if (current.at === undefined && Math.hypot(clientX - current.x, clientY - current.y) < LEAST_MOVE) return
    const { left, bottom } = room.current!.getBoundingClientRect()
    current.at = placeFor(clientX - current.left - left, bottom - clientY - current.below)
    setAt(current.at)
  }
  // A button that was moved was not pressed. The keyboard presses it without having it moved.
  const onClickCapture = (event: MouseEvent): void => {
    if (hasMoved.current && event.detail > 0 && box.current?.matches('button') === true) event.stopPropagation()
  }
  const share = `${y * 100}%`
  // As a share, this can get too little for a line when the window gets lower.
  const below = at === undefined && kept === place.home ? `var(--quick-chat-rest, ${share})`
    : at === undefined && y !== LOWEST && findUnderneath !== undefined ? `max(${share}, ${ROOM_FOR_LINE}px)` : share
  return (
    <>
      {hasFade && y === LOWEST && <i className="quick-chat-fade" />}
      <div
        ref={room}
        className="quick-chat-room"
        data-moving={at !== undefined || undefined}
        style={{ '--quick-chat-x': x, '--quick-chat-below': below } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onLostPointerCapture={letGo}
        // The second press can also be the start of a move.
        onDoubleClick={({ target }) => { if (target instanceof Element && target.matches('.quick-chat-grip') && !hasMoved.current) place.put(place.home) }}
        // The user may be in the middle of a sentence, and goes on with it.
        onMouseDown={(event) => { if (isHandle(event.target)) event.preventDefault() }}
        onClickCapture={onClickCapture}
      >
        {children}
      </div>
    </>
  )
}

/** Shows that the box can be moved, and moves it for those who do not drag. */
export function Grip({ box, place, findUnderneath, t }: Where & { t: ChatTranslate }) {
  const onKeyDown = (event: KeyboardEvent): void => {
    const direction = DIRECTIONS[event.key]
    const [inside, room] = [box.current, box.current?.parentElement]
    if (direction === undefined || !inside || !room) return
    event.preventDefault()
    const [now, whole] = [inside.getBoundingClientRect(), room.getBoundingClientRect()]
    const at = placeAt(now.left - whole.left + direction[0], whole.bottom - now.bottom + direction[1], whole, now, place.getSnapshot())
    place.put(findUnderneath === undefined ? at : restOf(at, whole.height))
  }
  return <button type="button" className="quick-chat-grip" title={t('box.move')} aria-label={t('box.move')} onKeyDown={onKeyDown} />
}
