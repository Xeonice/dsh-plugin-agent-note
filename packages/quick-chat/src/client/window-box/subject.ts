/** What the box over the window has to know of what the user has gathered in it, and how that goes to an agent. */
import type { ReactNode } from 'react'
import { pathPartsOf, relativePathUnder } from '@deepseek-ai/dsh-util-workspace-path'
import { mentionOf, oneLine } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import type { Enclosure, Kind, Subject } from '../../shared-with-plugins/client/subject.ts'
import { NOTHING } from '../../shared-with-plugins/client/written.ts'
import { nameFrom, type Parcel, type Picture } from '../../shared-with-plugins/client/outgoing.ts'
import type { Translate } from '../locales.ts'
import type { Talk } from '../sending/conversations.ts'
import type { CommentsInBox, GoingComments, MarkdownFile } from './comments.ts'
import { idOf, sourceOf, type GatheredStore, type Thing } from './gathered.ts'
import { calledOf, labelOf, messageFor, quoteOf } from './message.ts'

/** There is one such box, whatever dsh shows. */
export const WINDOW = 'window:box'

export interface InBox {
  /** Directory of the workspace that the conversation on the page belongs to. */
  readonly root: string | undefined
  readonly gathered: Pick<GatheredStore, 'getSnapshot' | 'drop' | 'sent'>
  readonly comments: Pick<CommentsInBox, 'getSnapshot' | 'leaveOut' | 'pack' | 'point' | 'withoutTools'>
  /** What puts something into dsh's own field. */
  readonly talk: Pick<Talk, 'offer' | 'quote' | 'inputOf'>
  /** Show the file, and the place in it, as far as dsh can do that. Undefined on a page that has no room for a file. */
  readonly show: ((thing: Thing) => void) | undefined
  /** Undefined for a file that is no picture dsh takes, or that cannot be read. The agent has its path all the same. */
  readonly pictureAt: (path: string) => Promise<Picture | undefined>
  readonly iconOf: (thing: Thing | 'comments' | 'pieces') => ReactNode
  /** Say something to the user that they still can read when the box is gone. */
  readonly tell: (text: string) => void
}

export function subjectOf({ root, gathered, comments, talk, show, pictureAt, iconOf, tell }: InBox, t: Translate): Subject {
  const { things, own } = gathered.getSnapshot()
  const going = comments.getSnapshot()
  const press = (thing: Thing) => show !== undefined && sourceOf(thing).kind === 'file' ? { onPress: () => { show(thing) } } : {}
  const pieces: Kind = { id: 'pieces', icon: iconOf('pieces'), all: count => t('window.pieces', { count }) }
  return {
    id: WINDOW,
    root,
    last: undefined,
    askers: [],
    enclosures: [
      ...things.map((thing): Enclosure => ({
        id: idOf(thing), icon: iconOf(thing), ...calledOf(thing, t), title: titleOf(thing, t), isEnough: false, isByItself: idOf(thing) === own, ...detailOf(thing, root, t),
        ...thing.kind === 'piece' ? { kind: pieces } : {}, ...press(thing), onDrop: () => { gathered.drop(idOf(thing)) },
      })),
      ...going === undefined ? [] : commentsIn(going, show, { comments, iconOf }, t),
    ],
    invite: t('window.invite'),
    withoutTools: comments.withoutTools(),
    onSession: undefined,
    pack: text => packAll({ things, going, text }, { gathered, comments, pictureAt }, t),
    onHandOver: (session) => {
      for (const thing of things) {
        if (thing.kind === 'file') talk.offer(session, { mention: mentionOf(thing.path), label: pathPartsOf(thing.path).name })
        else if (thing.kind === 'site') talk.inputOf(session).append({ ...NOTHING, text: `${thing.url} ` })
        else {
          const { origin } = thing.piece
          if (origin.kind === 'file') talk.offer(session, { mention: mentionOf(origin.path), label: pathPartsOf(origin.path).name })
          talk.quote(session, quoteOf(thing.piece, t))
        }
      }
      gathered.sent(things, session)
      // Only a box can write the message that has them in it. They can go to that conversation from where they are.
      if (going !== undefined) tell(t('window.commentsStay', { name: pathPartsOf(going.path).name }))
    },
  }
}

function commentsIn(file: GoingComments, show: InBox['show'], { comments, iconOf }: Pick<InBox, 'comments' | 'iconOf'>, t: Translate): readonly Enclosure[] {
  const kind: Kind = { id: 'comments', icon: iconOf('comments'), all: count => t('window.comments', { count }), isMarked: true }
  const { address, path } = file
  return file.items.map(({ id, text, passage }): Enclosure => ({
    id: `comment:${id}`, kind, icon: kind.icon, label: oneLine(text), title: text, detail: passage === undefined ? pathPartsOf(path).name : oneLine(passage), dropLabel: t('window.without'), isEnough: true,
    ...show === undefined ? {} : {
      onPress: () => {
        show({ kind: 'file', path, address })
        comments.point(file, id)
      },
    },
    onDrop: () => { comments.leaveOut(id) },
  }))
}

/** What tells it from others in a list of them: where a file is, or what a piece says. */
function detailOf(thing: Thing, root: string | undefined, t: Translate): { readonly detail?: string } {
  if (thing.kind === 'site') return {}
  if (thing.kind === 'file') {
    const directory = pathPartsOf(thing.path).directory.replace(/(?<=.)[/\\]$/, '')
    const below = root === undefined ? undefined : directory === root ? pathPartsOf(root).name : relativePathUnder(root, directory)
    return { detail: below ?? directory }
  }
  const { origin, text } = thing.piece
  return { detail: calledOf(thing, t).spot !== undefined ? oneLine(text) : origin.kind === 'file' ? pathPartsOf(origin.path).name : origin.title }
}

/** All of it, where the label only says what it is. */
function titleOf(thing: Thing, t: Translate): string {
  if (thing.kind !== 'piece') return thing.kind === 'file' ? thing.path : thing.url
  const { text } = thing.piece
  return calledOf(thing, t).spot === undefined ? text : `${labelOf(thing, t)}\n\n${text}`
}

interface Said {
  readonly things: readonly Thing[]
  readonly going: MarkdownFile | undefined
  readonly text: string
}

async function packAll({ things, going, text }: Said, { gathered, comments, pictureAt }: Pick<InBox, 'gathered' | 'comments' | 'pictureAt'>, t: Translate): Promise<Parcel> {
  const said = messageFor({ things, commented: going?.path, text }, t)
  // A picture says more than the path of one, which goes along for the agent to work on the file.
  const read = await Promise.all(things.map(thing => thing.kind === 'file' ? pictureAt(thing.path) : undefined))
  const commented = going && await comments.pack(going, said)
  const [first] = things
  return {
    text: commented?.text ?? said,
    pictures: read.filter(picture => picture !== undefined),
    name: nameFrom(text, going !== undefined ? t('window.nameComments', { name: pathPartsOf(going.path).name })
      : first !== undefined ? t('window.name', { name: labelOf(first, t) }) : t('send.new')),
    onSent: async (session) => {
      gathered.sent(things, session)
      await commented?.onSent(session)
    },
  }
}
