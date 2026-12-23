/**
 * Colours of text and of what is behind it. Markdown has no signs for them, so a document says them in the HTML that
 * Markdown lets through: `<span style="color:red">` and `<mark>`. People choose from a few shades that read well on
 * light and dark. A colour somebody else wrote is shown in the nearest shade and stays in the file as it is.
 */
import type { JSONContent } from '@tiptap/core'

/** In menu order. */
export const SHADES = ['gray', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const
export type Shade = typeof SHADES[number]

/** The mark for the colour behind text, and inside it the one for the colour of the text. */
export const COLOR_MARKS: readonly string[] = ['highlight', 'textColor']

/** What is written for a shade of text: a name that says the colour to an agent, and that other viewers know. */
export const INK: Readonly<Record<Shade, string>> = {
  gray: 'gray', red: 'red', orange: 'darkorange', yellow: 'goldenrod', green: 'green', blue: 'blue', purple: 'purple',
}
/** The same for what is behind the text. These are light, as other viewers keep text on `<mark>` black. */
export const PAPER: Readonly<Record<Shade, string>> = {
  gray: 'lightgray', red: 'lightcoral', orange: 'orange', yellow: 'yellow', green: 'lightgreen', blue: 'lightblue', purple: 'plum',
}

/** The colour names of CSS. Black and white are how text and paper look anyway, in one theme or the other. */
const NAMES: Readonly<Record<Shade | 'plain', string>> = {
  plain: 'black white snow ivory ghostwhite floralwhite',
  gray: 'gray grey darkgray darkgrey dimgray dimgrey lightgray lightgrey silver gainsboro whitesmoke slategray slategrey lightslategray lightslategrey darkslategray darkslategrey',
  red: 'red darkred firebrick crimson indianred maroon brown tomato salmon darksalmon lightsalmon coral lightcoral pink lightpink hotpink deeppink palevioletred mistyrose lavenderblush rosybrown',
  orange: 'orange darkorange orangered chocolate sienna saddlebrown peru sandybrown burlywood tan peachpuff bisque moccasin navajowhite blanchedalmond papayawhip antiquewhite linen seashell oldlace',
  yellow: 'yellow gold goldenrod darkgoldenrod palegoldenrod khaki darkkhaki lightyellow lemonchiffon lightgoldenrodyellow cornsilk beige wheat',
  green: 'green darkgreen forestgreen seagreen mediumseagreen lightseagreen darkseagreen limegreen lime lawngreen chartreuse greenyellow yellowgreen lightgreen palegreen springgreen mediumspringgreen olive olivedrab darkolivegreen teal darkcyan mediumaquamarine aquamarine honeydew mintcream',
  blue: 'blue navy darkblue mediumblue midnightblue royalblue dodgerblue deepskyblue steelblue cornflowerblue cadetblue skyblue lightskyblue lightblue lightsteelblue powderblue aliceblue azure cyan aqua lightcyan paleturquoise turquoise mediumturquoise darkturquoise',
  purple: 'purple indigo rebeccapurple darkviolet blueviolet darkorchid mediumorchid orchid violet magenta fuchsia darkmagenta mediumvioletred mediumpurple plum thistle lavender slateblue mediumslateblue darkslateblue',
}
const SHADE_OF_NAME = new Map(Object.entries(NAMES).flatMap(([shade, names]) => names.split(' ').map(name => [name, shade as Shade | 'plain'] as const)))

/** The shade a CSS colour is shown in, `plain` for one that is none, or undefined for what is not a colour here. */
export function shadeOf(color: string): Shade | 'plain' | undefined {
  const named = SHADE_OF_NAME.get(color)
  const numbers = named === undefined ? hslOf(color) : undefined
  if (numbers === undefined) return named
  const [hue, saturation, lightness] = numbers
  if (saturation * (1 - Math.abs(2 * lightness - 1)) < 0.1) return lightness < 0.25 || lightness > 0.97 ? 'plain' : 'gray'
  return hue < 15 || hue >= 330 ? 'red' : hue < 40 ? 'orange' : hue < 70 ? 'yellow' : hue < 180 ? 'green' : hue < 255 ? 'blue' : 'purple'
}

/** Hue in degrees, saturation and lightness from 0 to 1, of a colour written in numbers. */
function hslOf(color: string): readonly [number, number, number] | undefined {
  const [, kind, inside] = /^(rgb|hsl)a?\(([\d\s.,%/]+)\)$/.exec(color) ?? []
  const parts = inside?.split(/[\s,/]+/).filter(Boolean).map(part => Number.parseFloat(part))
  if (parts !== undefined && (parts.length < 3 || parts.length > 4 || parts.some(Number.isNaN))) return undefined
  if (kind === 'hsl') return [parts![0]! % 360, Math.min(1, parts![1]! / 100), Math.min(1, parts![2]! / 100)]
  const digits = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(color) ? color.slice(1) : undefined
  const step = digits === undefined || digits.length > 4 ? 2 : 1
  const rgb = parts?.slice(0, 3) ?? (digits === undefined ? undefined : [0, 1, 2].map(at => Number.parseInt(digits.slice(at * step, at * step + step).repeat(3 - step), 16)))
  if (rgb === undefined) return undefined
  const [red, green, blue] = rgb.map(value => Math.min(255, value) / 255) as [number, number, number]
  const most = Math.max(red, green, blue)
  const chroma = most - Math.min(red, green, blue)
  const lightness = most - chroma / 2
  if (chroma === 0) return [0, 0, lightness]
  const turn = most === red ? (green - blue) / chroma + 6 : most === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4
  return [turn * 60 % 360, chroma / (1 - Math.abs(2 * lightness - 1)), lightness]
}

/** Of a text: CSS colours as they are written, in lower case. */
export interface Colors {
  readonly ink?: string
  readonly paper?: string
}

/**
 * The colours a tag gives the text in it. Undefined for any other tag, and for one that also says something else,
 * such as a font size, which the editor would lose.
 */
export function colorsOf(tag: string): Colors | undefined {
  const [, name, attributes] = /^<(span|mark|font)((?:\s+[a-z]+=(?:"[^"<>]*"|'[^'<>]*'|[^\s"'`=<>]+))*)\s*>$/i.exec(tag) ?? []
  if (name === undefined) return undefined
  let colors: Colors = /^mark$/i.test(name) ? { paper: PAPER.yellow } : {}
  for (const [, attribute, value] of attributes!.matchAll(/([a-z]+)=("[^"]*"|'[^']*'|[^\s"']+)/gi)) {
    const said = value!.replace(/^(["'])(.*)\1$/s, '$2')
    const isColor = /^font$/i.test(name) && /^color$/i.test(attribute!)
    if (!isColor && !/^style$/i.test(attribute!)) return undefined
    for (const declaration of isColor ? [`color:${said}`] : said.split(';').filter(part => part.trim() !== '')) {
      const [, property, written] = /^(color|background(?:-color)?)\s*:\s*(.+)$/is.exec(declaration.trim()) ?? []
      const color = written?.toLowerCase().replace(/\s+/g, ' ')
      if (color === undefined || shadeOf(color) === undefined) return undefined
      colors = { ...colors, [/^color$/i.test(property!) ? 'ink' : 'paper']: color }
    }
  }
  return colors.ink === undefined && colors.paper === undefined ? undefined : colors
}

/** The tags around a text of these colours. */
export function tagsOf({ ink, paper }: Colors): { readonly open: string; readonly close: string } {
  const mark = paper === undefined ? '' : paper === PAPER.yellow ? '<mark>' : `<mark style="background-color:${paper}">`
  const span = ink === undefined ? '' : `<span style="color:${ink}">`
  return { open: mark + span, close: (span && '</span>') + (mark && '</mark>') }
}

/** The coloured text that `source` starts with, tags and all. */
export function coloredTextAt(source: string): { readonly raw: string; readonly text: string; readonly colors: Colors } | undefined {
  const [open, name] = /^<(span|mark|font)\b[^<>]*>/i.exec(source) ?? []
  const colors = open === undefined ? undefined : colorsOf(open)
  if (colors === undefined) return undefined
  let depth = 1
  // Neither an escaped sign nor anything in code is a tag.
  for (const tag of source.slice(open!.length).matchAll(/\\[\s\S]|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|<(\/?)(span|mark|font)\b[^<>]*>/gi)) {
    if (tag[3]?.toLowerCase() !== name!.toLowerCase()) continue
    depth += tag[2] === '' ? 1 : -1
    if (depth === 0) return { raw: source.slice(0, open!.length + tag.index + tag[0].length), text: source.slice(open!.length, open!.length + tag.index), colors }
  }
  return undefined
}

type Marks = NonNullable<JSONContent['marks']>

/** Give what is in a tag its colours, where no tag inside has given it others. */
export function inColors(node: JSONContent, { ink, paper }: Colors): JSONContent {
  const marks = node.marks ?? []
  const added = [{ type: 'highlight', color: paper }, { type: 'textColor', color: ink }]
    .filter(({ type, color }) => color !== undefined && !marks.some(mark => mark.type === type)).map(({ type, color }) => ({ type, attrs: { color } }))
  return { ...node, marks: [...marks, ...added] }
}

/** The node that {@link withTags} puts between the pieces of a text. */
export const COLOR_TAGS = 'colorTags'

/**
 * The same text with tags in the place of colour marks. Like any sign, a tag parts what is before it from what is
 * behind, so no other mark reaches across one. The text is unchanged when it has no colours.
 */
export function withTags(content: readonly JSONContent[]): readonly JSONContent[] {
  const colorMarks = (node: JSONContent | undefined): Marks => (node?.marks ?? []).filter(mark => COLOR_MARKS.includes(mark.type))
  const colors = (marks: Marks): Colors => {
    const of = (type: string): string | undefined => marks.find(mark => mark.type === type)?.attrs?.color as string | undefined
    const [paper, ink] = COLOR_MARKS.map(of)
    return { ...paper === undefined ? {} : { paper }, ...ink === undefined ? {} : { ink } }
  }
  if (!content.some(node => colorMarks(node).length > 0)) return content
  const out: JSONContent[] = []
  let on: Marks = []
  const turn = (marks: Marks): void => {
    const [before, after] = [tagsOf(colors(on)), tagsOf(colors(marks))]
    if (before.open !== after.open) out.push({ type: COLOR_TAGS, attrs: { html: before.close + after.open, marks } })
    on = marks
  }
  const isShown = ({ type, text }: JSONContent): boolean => type === 'text' ? text!.trim() !== '' : type !== 'hardBreak'
  content.forEach((node, at) => {
    // The colour of a line break or a space shows whether it was in the same tag as the text before and behind it. No
    // tag reaches across an empty line, which ends the paragraph.
    const rest = content.slice(at)
    const gap = rest.slice(0, rest.findIndex(isShown)).map(({ text }) => text ?? '\n')
    const next = colorMarks(rest.find(isShown))
    if (isShown(node)) turn(next)
    else if (colorMarks(node).length === 0 || /\n\s*\n/.test(gap.join('')) || tagsOf(colors(next)).open !== tagsOf(colors(on)).open) turn([])
    out.push({ ...node, marks: (node.marks ?? []).filter(mark => !COLOR_MARKS.includes(mark.type)) })
  })
  turn([])
  return out
}
