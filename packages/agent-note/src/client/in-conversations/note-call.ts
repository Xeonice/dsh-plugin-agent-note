/** What an agent does with a note, read from its call. */
import { DEEDS, notePath, type Deed, type OnRecord } from '../../both/contract.ts'
import { summaryOf } from '../../both/summary.ts'
import { nameOf } from '../library.ts'
import type { TalkTranslate } from '../talk-locales.ts'

export const NOTE_TOOLS = ['note_list', 'note_write', 'note_edit', 'note_manage', 'note_comment'] as const
export const isNoteTool = (name: string): boolean => (NOTE_TOOLS as readonly string[]).includes(name)

export type Doing = 'write' | 'edit' | 'list' | 'comments' | 'reply' | 'ask' | 'pin' | 'unpin' | 'move' | 'trash' | 'restore' | 'newFolder' | 'renameFolder' | 'deleteFolder' | 'picture' | 'manage'

const ACTIONS: Partial<Record<string, Doing>> = {
  note_write: 'write', note_edit: 'edit', note_list: 'list',
  // Before the agent has said what it wants to do.
  note_comment: 'comments', note_manage: 'manage',
  'note_comment list': 'comments', 'note_comment reply': 'reply', 'note_comment ask': 'ask',
  'note_manage pin': 'pin', 'note_manage unpin': 'unpin', 'note_manage move': 'move', 'note_manage trash': 'trash', 'note_manage restore': 'restore',
  'note_manage create_folder': 'newFolder', 'note_manage rename_folder': 'renameFolder', 'note_manage delete_folder': 'deleteFolder', 'note_manage add_picture': 'picture',
}

/** What the Host has put on record beside the result of a call. Other versions may have put something else there. */
export function onRecord(meta: unknown): OnRecord {
  const { total, path, title, did, from, count } = (typeof meta === 'object' ? meta ?? {} : {}) as { readonly [Key in keyof OnRecord]: unknown }
  return {
    ...typeof total === 'number' ? { total } : {},
    ...typeof path === 'string' ? { path } : {},
    ...typeof title === 'string' && title !== '' ? { title } : {},
    ...DEEDS.includes(did as Deed) ? { did: did as Deed } : {},
    ...typeof from === 'string' ? { from } : {},
    ...typeof count === 'number' ? { count } : {},
  }
}

export interface NoteCall {
  readonly doing: Doing
  /** Absolute path of the note where it is known, and still leads to it. */
  readonly path?: string
  /** Of the note, or the name of the folder. */
  readonly title?: string
}

/** What a call is about, from what the agent has written of it so far. */
export function noteCall(toolName: string, args: { text(key: string): string | undefined }, record: OnRecord, cwd: string | undefined, titleOf: (path: string) => string | undefined): NoteCall {
  const action = args.text('action')
  const doing = ACTIONS[action === undefined ? toolName : `${toolName} ${action}`] ?? ACTIONS[toolName]!
  const [name, given] = [args.text('name'), args.text('path')]
  if (doing === 'newFolder' || doing === 'renameFolder' || doing === 'deleteFolder') {
    const folder = doing === 'newFolder' ? name : args.text('folder')
    return { doing, ...folder === undefined ? {} : { title: folder } }
  }
  const absolute = (path: string): string | undefined => /^(?:[\\/]|[a-z]:)/i.test(path) ? path : cwd === undefined ? undefined : `${cwd.replace(/[\\/]$/, '')}/${path.replace(/^\.\//, '')}`
  const path = record.path !== undefined ? record.path
    // Elsewhere now, and only the Host knows where.
    : doing === 'move' || doing === 'trash' || doing === 'restore' ? undefined
    : given !== undefined ? absolute(given)
    : toolName === 'note_write' && name !== undefined ? absolute(notePath(name)) : undefined
  const written = doing === 'write' ? summaryOf(args.text('content') ?? '').title : ''
  const known = path ?? (given === undefined ? undefined : absolute(given))
  const title = record.title !== undefined ? record.title
    : written !== '' ? written
    : known === undefined ? undefined : titleOf(known) ?? nameOf(known)
  return { doing, ...path === undefined || doing === 'trash' ? {} : { path }, ...title === undefined || title === '' ? {} : { title } }
}

/** The note or the folder an agent does something with, in a sentence about that. */
export function nameIn(doing: Doing, title: string | undefined, t: TalkTranslate): string {
  const isFolder = doing === 'newFolder' || doing === 'renameFolder' || doing === 'deleteFolder'
  return title === undefined ? isFolder ? '' : t('card.someNote') : t(isFolder ? 'card.folder' : 'card.note', { title })
}
