/** What the box over the window has to know of what the user has gathered in it, and how that goes to an agent. */
import type { ReactNode } from 'react'
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { Subject } from '../../shared-with-plugins/client/subject.ts'
import type { Picture } from '../sending/conversations.ts'
import { nameFrom, type Parcel } from '../sending/deliver.ts'
import type { TalkTranslate } from '../../../../agent-note/src/client/talk-locales.ts'
import type { CommentsInBox, MarkdownFile } from './comments.ts'
import { idOf, sourceOf, type GatheredStore, type Thing } from './gathered.ts'
import { calledOf, labelOf, messageFor } from './message.ts'

/** There is one such box, whatever dsh shows. */
export const WINDOW = 'window:box'

export interface InBox {
  /** Directory of the workspace that the conversation on the page belongs to. */
  readonly root: string | undefined
  readonly gathered: Pick<GatheredStore, 'getSnapshot' | 'drop' | 'sent'>
  readonly comments: Pick<CommentsInBox, 'getSnapshot' | 'leaveOut' | 'pack' | 'withoutTools'>
  /** Show the file, and the place in it, as far as dsh can do that. Undefined on a page that has no room for a file. */
  readonly show: ((thing: Thing) => void) | undefined
  /** Undefined for a file that is no picture dsh takes, or that cannot be read. The agent has its path all the same. */
  readonly pictureAt: (path: string) => Promise<Picture | undefined>
  readonly iconOf: (thing: Thing | 'comments') => ReactNode
}

export function subjectOf({ root, gathered, comments, show, pictureAt, iconOf }: InBox, t: TalkTranslate): Subject {
  const { things } = gathered.getSnapshot()
  const going = comments.getSnapshot()
  const press = (thing: Thing) => show !== undefined && sourceOf(thing).kind === 'file' ? { onPress: () => { show(thing) } } : {}
  return {
    id: WINDOW,
    root,
    last: undefined,
    askers: [],
    enclosures: [
      ...going === undefined ? [] : [{
        id: 'comments', icon: iconOf('comments'), label: t('window.comments', { count: going.count }), title: going.path, dropLabel: t('box.without'), isEnough: true,
        ...press({ kind: 'file', path: going.path, address: going.address }), onDrop: () => { comments.leaveOut() },
      }],
      ...things.map(thing => ({
        id: idOf(thing), icon: iconOf(thing), ...calledOf(thing, t), title: titleOf(thing, t), isEnough: false,
        ...press(thing), onDrop: () => { gathered.drop(idOf(thing)) },
      })),
    ],
    invite: t('window.invite'),
    withoutTools: comments.withoutTools(),
    onSession: undefined,
    pack: text => packAll({ things, going, text }, { gathered, comments, pictureAt }, t),
  }
}

/** All of it, where the label only says what it is. */
function titleOf(thing: Thing, t: TalkTranslate): string {
  if (thing.kind !== 'piece') return thing.kind === 'file' ? thing.path : thing.url
  const { text } = thing.piece
  return calledOf(thing, t).spot === undefined ? text : `${labelOf(thing, t)}\n\n${text}`
}

interface Said {
  readonly things: readonly Thing[]
  readonly going: MarkdownFile | undefined
  readonly text: string
}

async function packAll({ things, going, text }: Said, { gathered, comments, pictureAt }: Pick<InBox, 'gathered' | 'comments' | 'pictureAt'>, t: TalkTranslate): Promise<Parcel> {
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
