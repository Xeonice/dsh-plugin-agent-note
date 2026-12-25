/** The room over a note in which the user can move the message box about. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import type { Translate } from '../locales.ts'
import { HOME, ROOM_FOR_LINE, ROOM_FOR_TITLE, place, placeAt, restOf, type Place } from './place.ts'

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
const NO_HANDLE = '.agent-note-box :is(button:not(.agent-note-grip), textarea, a, p, ul, .agent-note-talk)'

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

const textIn = (note: Element): HTMLElement | null => note.querySelector<HTMLElement>('.md-editor-text')

/**
 * Have a passage of a note scrolled to where the box is not over it.
 * @param box - undefined when there is none over this note.
 * @param passage - what is drawn of it.
 * @param scroll - brings the passage to the middle of what the text says is free.
 */
export function clearOf(box: Element | null | undefined, passage: Element | undefined, scroll: () => void): void {
  const note = box?.closest('.agent-note-text')
  const text = note && textIn(note)
  if (!box || !text) { scroll(); return }
  const [over, whole, at] = [box.getBoundingClientRect(), text.getBoundingClientRect(), passage?.getBoundingClientRect()]
  const sides = [{ from: whole.top, to: over.top }, { from: over.bottom, to: whole.bottom }].sort((one, other) => other.to - other.from - one.to + one.from)
  // The text goes no further than to its ends.
  const fits = ({ from, to }: { from: number; to: number }): boolean => {
    if (at === undefined) return true
    const wanted = (at.top + at.bottom - from - to) / 2
    const by = Math.min(Math.max(wanted, -text.scrollTop), text.scrollHeight - text.clientHeight - text.scrollTop)
    return at.top - by >= from && at.bottom - by <= to
  }
  const { from, to } = sides.find(fits) ?? sides[0]!
  // For this only: the user can still write on both sides of the box, and the text is not to go away from there.
  text.style.scrollPadding = `${from - whole.top}px 0 ${whole.bottom - to}px`
  scroll()
  text.style.scrollPadding = ''
}

export function Movable({ box, children }: { box: RefObject<HTMLElement | null>; children: ReactNode }) {
  const kept = useSyncExternalStore(place.subscribe, place.getSnapshot)
  /** Where it is while the user moves it. */
  const [at, setAt] = useState<Place>()
  const { x, y } = at ?? kept
  const room = useRef<HTMLDivElement>(null)
  const hold = useRef<Hold>(undefined)
  /** Whether the box was moved by what it was held by last. */
  const hasMoved = useRef(false)

  // The first and the last line of the note can be scrolled to where they are not behind the box, and what the user does
  // in the text is not done behind it.
  useLayoutEffect(() => {
    const [over, inside] = [room.current, box.current]
    const note = over?.parentElement
    const text = note && textIn(note)
    if (over === null || inside === null || !note || !text) return
    // Until the user goes on with something, the box is still about to be there, with all that belongs in it.
    let isPut = true
    const look = (): void => {
      const { offsetHeight: height, offsetTop: top } = inside
      // The page is out of sight, and comes back as it was.
      if (height === 0) return
      const below = over.clientHeight - top - height
      // An open box can take nearly all there is. Then the text goes on where there is more left of it.
      const isLow = below < ROOM_FOR_LINE && top >= below
      const under = inside.getBoundingClientRect().bottom - text.getBoundingClientRect().top
      const now = {
        box: isLow ? height + below : 0,
        over: !isLow && top < ROOM_AT_TOP ? under : 0,
        end: isLow ? height + below + 56 : Math.min(Math.max(below - ROOM_FOR_LINE, 0), 80),
        start: !isLow && top < ROOM_FOR_TITLE ? under + 16 : 0,
      }
      // What is drawn between the blocks can be out of sight.
      const first = text.querySelector('.tiptap > :not(.ProseMirror-widget)')
      const placeNow = (): number => first?.getBoundingClientRect().top ?? 0
      const [before, isAtStart] = [placeNow(), text.scrollTop === 0]
      for (const [name, value] of Object.entries(now)) note.style.setProperty(`--agent-note-${name}`, `${value}px`)
      const by = placeNow() - before
      // The text stays where it is, whatever the box does. Only when it is put over the beginning, that comes out from behind it.
      if (by !== 0 && !(isPut && isAtStart)) text.scrollTop += by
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
  }, [box, kept])
  useLayoutEffect(() => {
    const note = room.current?.parentElement
    return () => { for (const name of ['box', 'over', 'end', 'start']) note?.style.removeProperty(`--agent-note-${name}`) }
  }, [])

  const isHandle = (target: EventTarget): target is Element =>
    // A menu of the box is somewhere else on the page, and what happens there gets here all the same.
    target instanceof Element && box.current?.contains(target) === true && target.closest(NO_HANDLE) === null
  const placeFor = (left: number, below: number): Place => placeAt(left, below, room.current!.getBoundingClientRect(), box.current!.getBoundingClientRect(), kept)
  const letGo = (): void => {
    const at = hold.current?.at
    hold.current = undefined
    if (at === undefined) return
    hasMoved.current = true
    place.put(restOf(at, room.current!.clientHeight))
    setAt(undefined)
  }
  const onPointerDown = ({ target, button, isPrimary, pointerId, clientX, clientY }: PointerEvent): void => {
    if (button !== 0 || !isPrimary || !isHandle(target)) return
    const { left, bottom } = box.current!.getBoundingClientRect()
    hold.current = { pointer: pointerId, x: clientX, y: clientY, left: clientX - left, below: bottom - clientY }
    hasMoved.current = false
    // Other parts of the box may go while it is held by them. The grip stays, and has to know about a double click.
    const held = target.matches('.agent-note-grip') ? target : box.current!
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
  return (
    <>
      {y === HOME.y && <i className="agent-note-fade" />}
      <div
        ref={room}
        className="agent-note-room"
        data-moving={at !== undefined || undefined}
        // As a share, this can get too little for a line when the window gets lower.
        style={{ '--agent-note-x': x, '--agent-note-below': at === undefined && y !== HOME.y ? `max(${y * 100}%, ${ROOM_FOR_LINE}px)` : `${y * 100}%` } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onLostPointerCapture={letGo}
        // The second press can also be the start of a move.
        onDoubleClick={({ target }) => { if (target instanceof Element && target.matches('.agent-note-grip') && !hasMoved.current) place.put(HOME) }}
        // The user may be in the middle of a sentence, and goes on with it.
        onMouseDown={(event) => { if (isHandle(event.target)) event.preventDefault() }}
      >
        {children}
      </div>
    </>
  )
}

/** Shows that the box can be moved, and moves it for those who do not drag. */
export function Grip({ box, t }: { box: RefObject<HTMLElement | null>; t: Translate }) {
  const onKeyDown = (event: KeyboardEvent): void => {
    const direction = DIRECTIONS[event.key]
    const [inside, room] = [box.current, box.current?.parentElement]
    if (direction === undefined || !inside || !room) return
    event.preventDefault()
    const [now, whole] = [inside.getBoundingClientRect(), room.getBoundingClientRect()]
    place.put(restOf(placeAt(now.left - whole.left + direction[0], whole.bottom - now.bottom + direction[1], whole, now, place.getSnapshot()), whole.height))
  }
  return <button type="button" className="agent-note-grip" title={t('box.move')} aria-label={t('box.move')} onKeyDown={onKeyDown} />
}
