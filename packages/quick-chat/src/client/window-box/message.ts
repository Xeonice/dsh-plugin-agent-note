/**
 * What an agent gets when the user says something in the box over the window. It is plain Markdown, as any model reads it
 * and every dsh shows it, with or without this plugin:
 *
 *     @/path/of/fetch-statement.ts
 *
 *     > what the user has selected in it
 *     >
 *     > — lines 77–79
 *
 *     https://example.com/what-the-browser-shows
 *
 *     the user's sentence
 *
 * A file alone stands right in front of the sentence. With comments on a file, all of this stands behind them, in the
 * message that the plugin for comments writes.
 */
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import { inert, linesOf, mentionOf, oneLine, quoted } from '../../../../md-comments/src/shared-with-plugins/client/message.ts'
import type { Piece } from '../looking-at/piece.ts'
import type { Translate } from '../locales.ts'
import { sourceOf, type Thing } from './gathered.ts'

export interface Outgoing {
  readonly things: readonly Thing[]
  /** The path of the file with the comments this stands behind. They have named it by then. */
  readonly commented: string | undefined
  /** What the user says. May be empty. */
  readonly text: string
}

export function messageFor({ things, commented, text }: Outgoing, t: Translate): string {
  const said = linesOf(text).join('\n').trim()
  const parts = sourcesOf(things, commented).flatMap(({ name, pieces }) => [...name === undefined ? [] : [name], ...pieces.map(piece => linesOf(quoteOf(piece, t)).map(quoted).join('\n'))])
  const [only] = things.length === 1 && things[0]!.kind !== 'piece' ? parts : []
  return only === undefined ? [...parts, ...said === '' ? [] : [said]].join('\n\n') : `${only} ${said}`.trimEnd()
}

interface Source {
  readonly name: string | undefined
  readonly pieces: Piece[]
}

/** Each file once, with all that was selected in it, in the order in which they were first added. */
function sourcesOf(things: readonly Thing[], commented: string | undefined): readonly Source[] {
  const sources = new Map<string | undefined, Source>(commented === undefined ? [] : [[mentionOf(commented), { name: undefined, pieces: [] }]])
  for (const thing of things) {
    const name = nameOf(sourceOf(thing))
    const source = sources.get(name) ?? { name, pieces: [] }
    sources.set(name, source)
    if (thing.kind === 'piece') source.pieces.push(thing.piece)
  }
  return [...sources.values()]
}

/** Undefined for what an agent has no use for the name of. */
function nameOf(source: ReturnType<typeof sourceOf>): string | undefined {
  return source.kind === 'file' ? mentionOf(source.path) : source.kind === 'site' ? source.url : undefined
}

/** What it says, and where that is. */
export function quoteOf(piece: Piece, t: Translate): string {
  const place = placeOf(piece, t)
  return [...linesOf(inert(piece.text)), ...place === undefined ? [] : ['', `— ${inert(place)}`]].join('\n')
}

/** Where a piece is, in words. Undefined when what shows it does not say. */
function placeOf({ origin, where }: Piece, t: Translate): string | undefined {
  if (origin.kind === 'conversation') return t('window.ofConversation', { title: oneLine(origin.title) })
  if (origin.kind === 'other') return t('window.ofTerminal', { title: oneLine(origin.title) })
  return where?.kind === 'heading' ? oneLine(where.heading) : spotOf(where, t)
}

/** A place that is short and says exactly where it is. */
function spotOf(where: Piece['where'], t: Translate): string | undefined {
  if (where === undefined || where.kind === 'heading') return undefined
  if (where.kind === 'cells') return `${where.sheet}!${where.range}`
  const { from, to } = where
  const isOne = from === to
  if (where.kind === 'pages') return t(isOne ? 'window.page' : 'window.pages', { from, to })
  return where.isAbout === true ? t(isOne ? 'window.aboutLine' : 'window.aboutLines', { from, to }) : t(isOne ? 'window.line' : 'window.lines', { from, to })
}

/** What something is called on the page: by what it is and where, or by what it says itself. */
export interface Called {
  readonly label: string
  /** Tells it from others in the same file, so it is to be seen however long the label is. */
  readonly spot?: string
}

export function calledOf(thing: Thing, t: Translate): Called {
  if (thing.kind === 'site') return { label: siteOf(thing.url) }
  if (thing.kind === 'file') return { label: pathPartsOf(thing.path).name }
  const { origin, text, where } = thing.piece
  const spot = spotOf(where, t)
  return origin.kind === 'file' && spot !== undefined ? { label: pathPartsOf(origin.path).name, spot } : { label: oneLine(text) }
}

/** All of that in one line. */
export function labelOf(thing: Thing, t: Translate): string {
  const { label, spot } = calledOf(thing, t)
  return spot === undefined ? label : `${label} ${spot}`
}

/** An address as short as it can be to be told from others. */
function siteOf(url: string): string {
  return url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '')
}
