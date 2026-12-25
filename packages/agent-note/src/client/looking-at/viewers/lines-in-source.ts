/** Finds the lines of Markdown that some words on the page have come from. */

/** What is not on the page the way it is written. The same goes out of the words, so that code looks the same on both sides. */
const UNSEEN: readonly RegExp[] = [
  /<!--[^]*?-->/g,
  // The language of a block of code.
  /^[^\S\n]*(?:>[^\S\n]*)*(?:```|~~~).*$/gm,
  // The number in front of an item, and the box of a task.
  /^[^\S\n]*(?:>[^\S\n]*)*(?:[-*+]|\d+[.)])[^\S\n]+(?:\[[ xX]\][^\S\n])?/gm,
  // Pictures, what links lead to, and what other lines call that.
  /!\[[^\]\n]*\](?:\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]\n]*\])/g,
  /(?<=\])(?:\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|\[[^\]\n]*\])/g,
  /^[^\S\n]*\[[^\]\n]+\]:[^\S\n].*$/gm,
  /<\/?[a-z][\w-]*(?:\s[^<>\n]*)?\/?>/gi,
  /&(?:#\d+|#x[\da-f]+|[a-z]\w*);/gi,
]

/** @returns undefined when it is there more than once, or not at all: a wrong line is worse than none. */
export function linesInSource(source: string, words: string): { readonly from: number; readonly to: number } | undefined {
  const [there, wanted] = [lettersOf(source), lettersOf(words).letters]
  const at = wanted === '' ? -1 : there.letters.indexOf(wanted)
  if (at === -1 || there.letters.includes(wanted, at + 1)) return undefined
  return { from: there.lines[at]!, to: there.lines[at + wanted.length - 1]! }
}

/** What stays the same whatever the marks around it are, and the line of each. */
function lettersOf(text: string): { readonly letters: string; readonly lines: readonly number[] } {
  const seen = UNSEEN.reduce((text, unseen) => text.replace(unseen, found => found.replace(/[^\n]+/g, ' ')), text)
  let letters = ''
  const lines: number[] = []
  for (const [index, line] of seen.split('\n').entries()) {
    const kept = line.replace(/[^\p{L}\p{N}]/gu, '')
    letters += kept
    for (let at = 0; at < kept.length; at++) lines.push(index + 1)
  }
  return { letters, lines }
}
