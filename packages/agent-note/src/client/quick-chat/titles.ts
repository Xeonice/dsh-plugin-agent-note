/**
 * Says what notes are called where an agent has written the names of their files. Those of the user's notes only say when
 * they were started, and the page shows them nowhere.
 */
import { decoded, type NoteList, type NoteRow } from '../../both/contract.ts'
import { linesOf } from '../../both/summary.ts'
import { movedTo, titleIn, whereIn } from '../begun.ts'

/** A link with its address, or an address alone. A picture is neither. */
const LINK = /(?<!!)\[([^\][\n]*)\]\(((?:[^()\n]|\([^()\n]*\))*)\)|<(file:[^<>\n]+)>/gi
/** The name of a file as `newNotePath` makes it. One with more to it, such as a backup, is another file. */
const DATED = /(?<![a-z\d.-]|[a-z\d]_)\d{8}-\d{9}\.md(?![a-z\d-]|[._][a-z\d])/gi

/** What can be in front of a path, after a sign that is no part of one. */
const START = String.raw`(?:^|[^\w./\\~$%{}@-])`
const WHOLE = new RegExp(String.raw`${START}(@|file://(?:localhost|/)?)?$`, 'i')
const PART = new RegExp(`${START}(@|(?:…|\\.{3})/)?$`)
const AT_HOME = /((?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)\/)$/
/** Where a path can no longer be the one that began before: another line, code, or a new part of the sentence. */
const BREAK = /\n|\.md|[`"“”「」《》，。；：、！？]/
/** No path is longer. */
const MOST_PATH = 4096

/** Where a note is or was: the directory of the notes, and the folder in that, which the page shows. */
interface Place {
  readonly root: string
  /** Ends with a slash unless it is empty. */
  readonly folder: string
}

/**
 * The text of a Markdown document in one line, with the titles of notes.
 * @param say - how a title is written in a text. It is empty for a note without text.
 */
export function plainWith(list: NoteList | undefined, say: (title: string) => string): (markdown: string) => string {
  if (list === undefined) return markdown => linesOf(markdown).join(' ')
  /** By the names of their files. Undefined for one that two of them have. */
  const known = new Map<string, NoteRow | undefined>()
  for (const row of list.notes) known.set(nameIn(row.path), known.has(nameIn(row.path)) ? undefined : row)
  const places = new Map<NoteRow, readonly Place[]>()
  /** The note a file name stands for, with the path in front of it. That of a copy leads elsewhere, or to nothing the page knows of. */
  const noteAt = (before: string, file: string): { readonly row: NoteRow; readonly path: Path } | undefined => {
    const row = known.get(file)
    if (row === undefined) return undefined
    // Two names with a slash between them are no path.
    if (!/[\\/]$/.test(before) || /\.md[\\/]$/.test(before)) return { row, path: { length: 0, folder: '' } }
    if (!places.has(row)) places.set(row, placesOf(row, list))
    const path = pathBefore(before, file, places.get(row)!)
    return path && { row, path }
  }
  return (markdown) => {
    /** The titles that were put in, each with the folders in front of it. */
    const said = new Map<string, Set<string>>()
    const named = (title: string, folder: string, before: string): string => {
      said.set(title, (said.get(title) ?? new Set()).add(folder))
      // One that is in quotation marks already gets no more of them.
      const isQuoted = title !== '' && before.slice(-10).replace(/[`*_]+$/, '').endsWith(say(title)[0]!)
      return escaped(folder + (isQuoted ? title : say(title)))
    }
    const withTitles = (text: string): string => {
      let result = ''
      let from = 0
      for (const { 0: file, index } of text.matchAll(DATED)) {
        const note = noteAt(text.slice(Math.max(0, index - MOST_PATH), index), file)
        if (note === undefined) continue
        result += text.slice(from, index - note.path.length)
        result += named(note.row.title, note.path.folder, result)
        from = index + file.length
      }
      return result + text.slice(from)
    }
    const titleAt = (path: string): string | undefined => {
      const file = nameIn(path)
      // Another name, such as "plan.md", needs all of the path.
      return titleIn(path)({ list }) ?? (file.replace(DATED, '') === '' ? noteAt(path.slice(0, -file.length), file)?.row.title : undefined)
    }
    let result = ''
    let from = 0
    for (const { 0: link, 1: words, 2: address, 3: alone, index } of markdown.matchAll(LINK)) {
      result += withTitles(markdown.slice(from, index))
      const path = pathOf(address ?? alone!)
      const title = titleAt(path)
      if (words === undefined || isNameOf(words, path)) result += title === undefined ? link : named(title, '', result)
      // What a link says for itself stays as it is. If it leads to a copy, the name in it is that of the copy.
      else result += title === undefined && words.includes(nameIn(path)) ? link : `[${withTitles(words)}](${address})`
      from = index + link.length
    }
    result += withTitles(markdown.slice(from))
    return [...said].reduce(saidOnce, linesOf(result).join(' '))
  }
}

/** A text without what is in brackets behind a title when that is only the title again: an agent wrote it there, and the file to say which one it is. */
function saidOnce(text: string, [title, folders]: readonly [string, ReadonlySet<string>]): string {
  if (title === '') return text
  const literal = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
  const [name, folder] = [`${literal(title)}[》”"」]?`, `(?:${[...folders].map(literal).join('|')})?`]
  const again = `\\s*${folder}[《“"「]?${name}\\s*`
  return text.replace(new RegExp(`(?<!\\w)(${name})\\s*(?:\\(${again}\\)|（${again}）)`, 'g'), '$1')
}

const nameIn = (path: string): string => path.split(/[\\/]/).at(-1)!
const slashed = (path: string): string => path.replaceAll('\\', '/')
/** Text as Markdown that says just that. */
const escaped = (text: string): string => text.replace(/[!-/:-@[-`{-~]/g, '\\$&')

/** The path a link leads to, without the line it may name. */
function pathOf(address: string): string {
  const path = address.trim().replace(/^<(.*)>$/, '$1').replace(/^file:\/\/(?:localhost)?/i, '').replace(/^\/(?=[a-z]:)/i, '')
  return decoded(path.replace(/(?:[?#][^\\/]*|(?::\d+(?:-\d+)?)+)$/, ''))
}

/** Whether a link only says which file it leads to. */
function isNameOf(words: string, path: string): boolean {
  const said = nameIn(words.replace(/^[\s`*]+|[\s`*]+$/g, ''))
  return said !== '' && (said === nameIn(path) || `${said}.md` === nameIn(path))
}

/** Where a note is, and where it was before, as an answer may be older than its last move or tell of that. */
function placesOf({ path }: NoteRow, list: NoteList): Place[] {
  const before = list.moved.map(({ from, to }) => movedTo(path, to, from)).filter(was => was !== path && nameIn(was) === nameIn(path) && whereIn(list, was) === path)
  return [path, ...before].map(slashed).flatMap((path) => {
    const [folder, library] = [path.slice(0, -nameIn(path).length), slashed(list.library)]
    if (!folder.startsWith(`${library}/`)) return [{ root: folder.slice(0, -1), folder: '' }]
    return [...new Set([library, slashed(list.libraryLink)])].map(root => ({ root, folder: folder.slice(library.length + 1) }))
  })
}

/** What a text ends with that a file name follows: how much of it is a path, and the folder that leads to. */
interface Path {
  readonly length: number
  readonly folder: string
}

/** The path at the end of a text if it leads to one of the places. It may have only the last part of that. */
function pathBefore(text: string, file: string, places: readonly Place[]): Path | undefined {
  // An address has signs of the folder's name encoded. Only the last one in the text leads to this file.
  const address = /file:\/\/(?:(?!file:)[^\s`"<>])*$/i.exec(text)?.[0]
  const led = address === undefined ? undefined : slashed(pathOf(address + file))
  const there = places.find(({ root, folder }) => led === `${root}/${folder}${file}`)
  if (there !== undefined) return { length: address!.length, folder: there.folder }
  const written = slashed(text)
  for (const { root, folder } of places) {
    const parts = root.split('/')
    for (let left = parts.length; left >= 0; left -= 1) {
      const path = [...parts.slice(parts.length - left), folder].join('/')
      if (path === '' || !written.endsWith(path)) continue
      const before = written.slice(0, -path.length)
      const isWhole = left === parts.length
      // "~/notes" may be a directory of the user's own, so from there it takes more of the path to know it.
      const start = (isWhole ? WHOLE : PART).exec(before) ?? (isWhole || left < 2 ? undefined : AT_HOME.exec(before))
      if (!start) continue
      const { length } = start[1] ?? ''
      if (isWhole || !isWithin(before.slice(0, before.length - length))) return { length: path.length + length, folder }
    }
  }
  return undefined
}

/** Whether what follows a text is only the rest of a path in it, as "notes/" in "~/Meeting notes/", or of what is in code there. */
function isWithin(text: string): boolean {
  const line = text.slice(text.lastIndexOf('\n') + 1)
  const begun = line.split(BREAK).at(-1)!
  return begun.includes('/') || begun !== '' && line.split('`').length % 2 === 0
}
