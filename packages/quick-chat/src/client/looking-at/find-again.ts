/** Finds words that were selected once, in what is on the page now. */
import { asWritten } from './viewers/characters.ts'

export interface Place {
  readonly from: number
  readonly to: number
}

/** Every place where the words are. Lines may break elsewhere than they did, and a PDF may have other characters for them. */
export function placesOf(words: string, all: string): readonly Place[] {
  const [wanted, there] = [lettersOf(words).letters, lettersOf(all)]
  const places: Place[] = []
  for (let at = wanted === '' ? -1 : there.letters.indexOf(wanted); at !== -1; at = there.letters.indexOf(wanted, at + 1)) {
    places.push({ from: there.at[at]!, to: there.at[at + wanted.length - 1]! + 1 })
  }
  return places
}

function lettersOf(text: string): { readonly letters: string; readonly at: readonly number[] } {
  let letters = ''
  const at: number[] = []
  for (let index = 0; index < text.length; index++) {
    // One character may stand for two letters.
    for (const letter of asWritten(text[index]!)) {
      if (/\s/.test(letter)) continue
      letters += letter
      at.push(index)
    }
  }
  return { letters, at }
}

/** The range of a place in all the text of an element. */
export function rangeAt({ from, to }: Place, element: Element): Range | undefined {
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let [passed, hasBegun] = [0, false]
  for (let node = texts.nextNode(); node instanceof Text; node = texts.nextNode()) {
    const end = passed + node.length
    if (!hasBegun && from < end) {
      range.setStart(node, from - passed)
      hasBegun = true
    }
    if (hasBegun && to <= end) {
      range.setEnd(node, to - passed)
      return range
    }
    passed = end
  }
  return undefined
}
