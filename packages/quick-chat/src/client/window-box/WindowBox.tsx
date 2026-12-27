/** The box over the whole window, for all that dsh shows. Until the user opens it, there is a round button in its place. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react'
import { IconQuoteOutlineRegular, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { takesKeyboard } from '../../../../md-comments/src/shared-with-plugins/client/fields.ts'
import { bringOut } from '../looking-at/bring-out.ts'
import type { InFront, Selected } from '../looking-at/piece.ts'
import type { SelectedStore } from '../looking-at/selected.ts'
import { ChatBox } from '../chat-box/ChatBox.tsx'
import type { BoxField } from '../../shared-with-plugins/client/clear-of.ts'
import type { Kept } from '../../shared-with-plugins/client/kept.ts'
import { Movable } from '../chat-box/Movable.tsx'
import type { PlaceStore } from '../../shared-with-plugins/client/place.ts'
import type { Setting } from '../../shared-with-plugins/client/setting.ts'
import { standingIn, useStanding, type Standing } from '../chat-box/standing.ts'
import type { Guests } from '../guests.ts'
import type { Talk } from '../sending/conversations.ts'
import { openFailure } from '../sending/failure.ts'
import type { AroundStore } from './around.ts'
import { AskBar } from './AskBar.tsx'
import { bringOutBars } from './bars-behind.ts'
import type { CommentsInBox } from './comments.ts'
import { idOf, wholeOf, type GatheredStore, type Thing } from './gathered.ts'
import { iconOf } from './icons.tsx'
import { labelOf } from './message.ts'
import { pictureAt } from './pictures.ts'
import { onPageChange } from './page-changes.ts'
import { hasPlace, type PresenceStore } from './presence.ts'
import { BARS, ROOM, TOP, openHeight, type Rest } from './rest.ts'
import { WINDOW, subjectOf } from './subject.ts'

export interface WindowBoxInjected {
  readonly talk: Talk
  readonly kept: Kept
  readonly place: PlaceStore
  readonly gathered: GatheredStore
  readonly comments: CommentsInBox
  readonly presence: PresenceStore
  readonly rest: Rest
  readonly field: RefObject<BoxField | null>
  /** What the right sidebar shows right now. */
  readonly inFront: () => InFront | undefined
  readonly show: (thing: Thing) => void
  /** The file at this path, as dsh knows it. */
  readonly fileAt: (path: string) => Thing
  /** The user presses the round button, */
  readonly onOpen: () => void
  /** and wants it back. */
  readonly onPutAway: () => void
  readonly onAsk: (selected: Selected) => void
  readonly hooks: { readonly selected: SelectedStore; readonly around: AroundStore; readonly guests: Guests }
}

type Props = PropsRuntime<'shell.overlay'> & InjectFace<WindowBoxInjected> & PropsRenderFactories & PropsLocale<'quickChat'>

export function WindowBox(props: Props) {
  const Portal = props.useDocumentPortal()
  return <Portal><Layer {...props} /></Portal>
}

function Layer(props: Props) {
  const { talk, kept, place, gathered, comments, presence, rest, onAsk, useSelected, useAround, useGuests, t } = props
  const { isOpen } = useSyncExternalStore(presence.subscribe, presence.getSnapshot)
  const { things } = useSyncExternalStore(gathered.subscribe, gathered.getSnapshot)
  const going = useSyncExternalStore(comments.subscribe, comments.getSnapshot)
  const pictures = useSyncExternalStore(kept.pictures.subscribe, () => kept.pictures.of(WINDOW))
  const files = useSyncExternalStore(kept.files.subscribe, () => kept.files.of(WINDOW))
  const resting = useSyncExternalStore(rest.subscribe, rest.getSnapshot)
  const isMoved = useSyncExternalStore(place.subscribe, place.getSnapshot) !== place.home
  const selected = useSelected(selected => selected)
  const panel = useAround(({ panel }) => panel)
  const hasOther = useGuests(guests => guests.some(({ page }) => page === panel))
  useLayoutEffect(() => rest.follow(), [rest])
  useEffect(bringOutBars, [])
  useLayoutEffect(() => talk.sends.subscribe(() => { comments.send(talk.sends.of(WINDOW)?.isGoing === true) }), [talk, comments])
  /** Said here, as the box may be gone by then. */
  const [notice, setNotice] = useState<{ readonly text: string }>()
  const tell = useCallback((text: string): void => { setNotice({ text }) }, [])

  const count = things.length + pictures.length + files.length
  const hasPlaceFor = (standing: Standing | undefined): boolean => hasPlace(panel, hasOther, count > 0 || going !== undefined || kept.typed.get(WINDOW) !== undefined, standing)
  // Where the user has put it, there is as much room as they want there to be.
  const style = {
    '--quick-chat-room': `calc(${TOP}px + var(${BARS}, 0px))`,
    '--quick-chat-rest': `${resting.below - ROOM}px`,
    ...isMoved ? {} : { '--quick-chat-height': `${openHeight(resting)}px` },
    // It stays that wide when the user moves it, so that nothing jumps under their hand.
    ...resting.beside === undefined ? {} : { '--quick-chat-width': `${resting.beside.width}px`, '--quick-chat-right': `${resting.beside.right}px` },
  } as CSSProperties
  return (
    <div className="quick-chat-window" style={style}>
      {isOpen ? <Box {...props} hasPlaceFor={hasPlaceFor} tell={tell} /> : <Round {...props} count={count} hasPlaceFor={hasPlaceFor} />}
      {selected !== undefined && <AskBar selected={selected} onAsk={() => { onAsk(selected) }} t={t} />}
      {notice !== undefined && <Toast key={notice.text} text={notice.text} icon={<IconWarningOutlineRegular size={16} />} holdMs={6000} onDone={() => { setNotice(undefined) }} />}
    </div>
  )
}

interface PlaceFor {
  /** Whether it is to be on this page, given how it goes on in its conversations. */
  readonly hasPlaceFor: (standing: Standing | undefined) => boolean
}

function Round({ talk, place, presence, count, hasPlaceFor, onOpen, useAround, t }: Props & PlaceFor & { readonly count: number }) {
  const button = useRef<HTMLButtonElement>(null)
  const session = useAround(({ session }) => session)
  const standing = useStanding(talk, WINDOW, session)
  const isThere = hasPlaceFor(standing)
  // The user has put the box away with the keyboard, or can open it again with that.
  useLayoutEffect(() => { if (isThere && takesKeyboard(presence.getSnapshot().occasion)) button.current?.focus() }, [isThere, presence])
  if (!isThere) return null
  const says = [t('window.open'), ...count === 0 ? [] : [t('window.with', { count })], ...standing === undefined ? [] : [t(SAYS[standing])]].join(t('window.and'))
  return (
    <Movable box={button} place={place} findUnderneath={undefined} hasFade={false}>
      <button ref={button} type="button" className="quick-chat-round" data-standing={standing} title={says} aria-label={says} onClick={onOpen}>
        <IconQuoteOutlineRegular size={20} />
        {count > 0 && <b>{count}</b>}
      </button>
    </Movable>
  )
}

const SAYS = { asking: 'box.asking', running: 'box.working', unseen: 'window.news' } as const

function Box({ talk, kept, place, gathered, comments, presence, field, inFront, show, fileAt, onPutAway, hasPlaceFor, renderFactorySlot, useAround, tell, t }: Props & PlaceFor & { readonly tell: (text: string) => void }) {
  const { occasion } = useSyncExternalStore(presence.subscribe, presence.getSnapshot)
  const { things } = useSyncExternalStore(gathered.subscribe, gathered.getSnapshot)
  const commented = useSyncExternalStore(comments.subscribe, comments.getSnapshot)?.path
  const [session, panel] = [useAround(({ session }) => session), useAround(({ panel }) => panel)]
  /** The page the user has it on. On another one that is not a conversation, it covers what they have come for. */
  const [page, setPage] = useState(panel)
  if (panel === null && page !== null) setPage(null)
  const isInTheWay = panel !== null && panel !== page
  const root = useSyncExternalStore(talk.workspaces.subscribe, () => rootOf(session, talk))
  const standings = useMemo(() => standingIn(talk, WINDOW, session), [talk, session])
  const isThere = hasPlaceFor(useSyncExternalStore(standings.subscribe, standings.getSnapshot))

  /** What the sidebar shows is known only by asking. */
  const [front, setFront] = useState(inFront)
  const look = useCallback((): void => {
    const now = inFront()
    setFront(before => (before && idOf(before)) === (now && idOf(now)) ? before : now)
  }, [inFront])
  useEffect(() => onPageChange(look), [look])
  const setting = useMemo((): Setting => {
    // The agent is told what a piece is from, and what the comments are on.
    const isNew = front !== undefined && !things.some(thing => wholeOf(thing) === idOf(front)) && !(front.kind === 'file' && front.path === commented)
    return {
      place, hasFade: false, opensBeside: session !== undefined, shownByDsh: session,
      // What stands there by itself takes no more room than it has to.
      isOpenAtFirst: occasion !== undefined,
      offer: isNew ? { icon: iconOf(front), label: labelOf(front, t), title: t('window.front', { name: labelOf(front, t) }), onPick: () => { gathered.add(front) } } : undefined,
      onFile: (path) => { gathered.add(fileAt(path)) },
      // The keyboard stays with the page the user has gone to.
      onPutAway: () => { if (isInTheWay) presence.leave(); else onPutAway() }, isInTheWay,
    }
  }, [place, presence, gathered, session, front, things, commented, isInTheWay, occasion, fileAt, onPutAway, t])

  useLayoutEffect(() => { if (isThere && takesKeyboard(occasion)) field.current?.focus() }, [isThere, occasion])
  // What the user asks about is not behind the box, also once that shows all of the conversation.
  useLayoutEffect(() => {
    const box = field.current?.box
    const about = occasion?.about
    if (!box || about === undefined) return
    let height = 0
    const sizes = new ResizeObserver(() => {
      const now = box.getBoundingClientRect()
      if (now.height > height) bringOut(about, now)
      height = now.height
    })
    sizes.observe(box)
    return () => { sizes.disconnect() }
  }, [isThere, occasion])
  // On a page without a place for it, it still puts itself away. What it says after that, the user has not seen.
  if (!isThere && !isInTheWay) return null
  return (
    // Where the user has gone in a browser tab changes nothing on the page.
    <div onPointerEnter={look}>
      <ChatBox
        subject={subjectOf({ root, gathered, comments, talk, show: session === undefined ? undefined : show, pictureAt, iconOf, tell }, t)}
        talk={talk}
        kept={kept}
        setting={setting}
        findUnderneath={undefined}
        field={field}
        onOpen={(session) => {
          talk.open(session).then(() => {
            // It goes on in the field of dsh's own that is there. What comes next in the box is not to get into it.
            talk.leave(WINDOW, session)
            presence.leave()
          }, (cause: unknown) => { tell(openFailure(cause, t)) })
        }}
        conversation={over => renderFactorySlot('quick-chat.chat', over)}
        t={t}
      />
    </div>
  )
}

const rootOf = (session: string | undefined, { workspaces }: Talk): string | undefined =>
  workspaces.getSnapshot().items.find(({ sessionIds }) => (sessionIds as readonly string[]).includes(session ?? ''))?.path
