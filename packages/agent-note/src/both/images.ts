/** The addresses of pictures in the Markdown of a note. */
import { imageNameOf } from './contract.ts'

/**
 * The addresses in a note that can lead to a picture of its shelf: in a link, an image or a definition, bare or in
 * `<>`, and in HTML. Code comes first, so that what only looks like an address there is passed over.
 */
const CODE_OR_ADDRESS = new RegExp([
  /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?<fence>`{3,}|~{3,})[^]*?(?:\n[ \t>]*\k<fence>[`~]*[ \t]*(?=\r?\n|(?![^]))|(?![^]))/,
  /(?<![`\\])(?<ticks>`+)(?!`)(?:(?!\n[ \t]*\r?\n)[^])*?(?<!`)\k<ticks>(?!`)/,
  /(?<=\](?:\(|:)\s*<)(?:\.{1,2}\/)*\.assets\/[^<>\n]+(?=>)/,
  /(?<==\s*")(?:\.{1,2}\/)*\.assets\/[^"\n]+(?=")|(?<==\s*')(?:\.{1,2}\/)*\.assets\/[^'\n]+(?=')/,
  /(?<=\](?:\(|:)\s*|=)(?:\.{1,2}\/)*\.assets\/(?:\\.|[^\s\\<>"'`])+?\.(?:png|jpe?g|gif|webp)(?=[\s)>]|(?![^]))/,
].map(({ source }) => source).join('|'), 'gim')

/** Replace the address of each picture of the shelf that a note shows. */
export function mapImages(text: string, change: (name: string, written: string) => string): string {
  return text.replace(CODE_OR_ADDRESS, (written: string) => {
    const name = written.startsWith('.') ? imageNameOf(unescaped(written)) : undefined
    return name === undefined ? written : change(name, written)
  })
}

/** Markdown with the characters that `\` and `&amp;` stand for. */
export function unescaped(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1').replaceAll('&amp;', '&')
}

/** Names of the pictures of the shelf that a note shows. */
export function imagesIn(text: string): Set<string> {
  const names = new Set<string>()
  mapImages(text, (name, written) => { names.add(name); return written })
  return names
}

/**
 * Bring what is typed along to a note that has gone to another folder or shelf, where its pictures have other addresses.
 * @param before - what the note said when that was typed.
 * @returns undefined when the note says something else now besides those.
 */
export function broughtAlong(typed: string, before: string, now: string): string | undefined {
  const [was, is] = [apart(before), apart(now)]
  if (was.rest !== is.rest || was.addresses.length !== is.addresses.length) return undefined
  const next = new Map(was.addresses.map((address, index) => [address, is.addresses[index]!]))
  return mapImages(typed, (_, written) => next.get(written) ?? written)
}

/** A text without the addresses of its pictures, and those. */
function apart(text: string): { readonly rest: string; readonly addresses: readonly string[] } {
  const addresses: string[] = []
  const rest = mapImages(text, (_, written) => { addresses.push(written); return '\0' })
  return { rest, addresses }
}
