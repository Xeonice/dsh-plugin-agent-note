/** The toolbar's colours: one button, and a panel with a row for the text and a row for what is behind it. */
import { useEffect, useRef, type KeyboardEvent } from 'react'
import { IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Mark } from '@tiptap/pm/model'
import { useEditorState, type Editor } from '@tiptap/react'
import type { Translate } from '../locales.ts'
import { INK, PAPER, SHADES, shadeOf, type Shade } from '../markdown/colors.ts'

const KINDS = {
  ink: { mark: 'textColor', names: INK },
  paper: { mark: 'highlight', names: PAPER },
} as const
type ColorKind = keyof typeof KINDS

const CHOICES = ['none', ...SHADES] as const
type Choice = typeof CHOICES[number]

export function ColorMenu({ editor, open, onToggle, onClose, t }: {
  editor: Editor
  open: boolean
  onToggle: () => void
  onClose: () => void
  t: Translate
}) {
  const button = useRef<HTMLButtonElement>(null)
  const at = useEditorState({
    editor,
    selector: ({ editor }) => ({
      ink: shadeAt(editor, KINDS.ink.mark),
      paper: shadeAt(editor, KINDS.paper.mark),
      canColor: editor.can().setMark(KINDS.ink.mark),
    }),
  })
  const nameOf = (kind: ColorKind, choice: Choice): string => t(choice === 'none' ? `${kind}.none` : `shade.${choice}`)
  const now = (['ink', 'paper'] as const).flatMap(kind => at[kind] === undefined || at[kind] === 'none' ? [] : [t('tool.shade', { tool: t(`tool.${kind}`), shade: nameOf(kind, at[kind]) })])

  // The panel stays for the other colour. Whoever goes on writing is done with it.
  useEffect(() => {
    if (!open) return
    const text = editor.view.dom
    const closeOnKey = (event: globalThis.KeyboardEvent): void => { if (!/^(?:Shift|Control|Alt|Meta)$/.test(event.key)) onClose() }
    text.addEventListener('keydown', closeOnKey)
    // Text can also come without keys, such as by voice.
    text.addEventListener('beforeinput', onClose)
    return () => {
      text.removeEventListener('keydown', closeOnKey)
      text.removeEventListener('beforeinput', onClose)
    }
  }, [editor, onClose, open])

  const row = (kind: ColorKind) => {
    const { mark, names } = KINDS[kind]
    return (
      <div role="group" aria-label={t(`tool.${kind}`)}>
        <span aria-hidden>{t(`tool.${kind}`)}</span>
        {CHOICES.map(choice => (
          <button
            key={choice}
            type="button"
            role="menuitemradio"
            aria-checked={at[kind] === choice}
            title={nameOf(kind, choice)}
            aria-label={nameOf(kind, choice)}
            // The text keeps its focus and selection.
            onMouseDown={(event) => { event.preventDefault() }}
            onClick={() => {
              if (choice === 'none') editor.chain().unsetMark(mark).run()
              else editor.chain().setMark(mark, { color: names[choice] }).run()
            }}
          >
            <span className="md-editor-swatch" data-kind={kind} data-md-shade={choice} aria-hidden>A</span>
          </button>
        ))}
      </div>
    )
  }

  return (
    <Menu
      open={open}
      portal
      listClassName="md-editor-colors"
      anchor={(
        <button
          ref={button}
          type="button"
          title={t('tool.color')}
          aria-label={[t('tool.color'), ...now].join(' ')}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={!at.canColor}
          onMouseDown={(event) => { event.preventDefault() }}
          onClick={onToggle}
        >
          <span className="md-editor-swatch" data-kind="paper" data-md-shade={at.paper} aria-hidden>
            <span className="md-editor-swatch" data-kind="ink" data-md-shade={at.ink}>A</span>
          </span>
          <IconChevronDownOutlineRegular size={12} />
        </button>
      )}
      onClose={() => {
        onClose()
        // Escape puts the focus on the button. The colours were for the text, so writing goes on there.
        requestAnimationFrame(() => { if (document.activeElement === button.current) editor.commands.focus() })
      }}
    >
      <div onKeyDown={walk}>
        {row('ink')}
        {row('paper')}
      </div>
    </Menu>
  )
}

/** Arrow keys go to the swatch beside, above and below. */
function walk(event: KeyboardEvent<HTMLElement>): void {
  const swatches = [...event.currentTarget.querySelectorAll('button')]
  const at = swatches.indexOf(event.target as HTMLButtonElement)
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -CHOICES.length, ArrowDown: CHOICES.length }[event.key]
  if (at === -1 || step === undefined) return
  event.preventDefault()
  swatches[(at + step + swatches.length) % swatches.length]!.focus()
}

/** The shade of all that is selected. Undefined where it has several. */
function shadeAt({ state }: Editor, mark: string): Choice | undefined {
  const shadeIn = (marks: readonly Mark[]): Choice => {
    const color = marks.find(({ type }) => type.name === mark)?.attrs.color as string | undefined
    const shade: Shade | 'plain' | undefined = color === undefined ? undefined : shadeOf(color)
    return shade === undefined || shade === 'plain' ? 'none' : shade
  }
  const { empty, ranges, $from } = state.selection
  if (empty) return shadeIn(state.storedMarks ?? $from.marks())
  const shades = new Set<Choice>()
  for (const { $from, $to } of ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, _at, parent) => {
      if (node.isInline && node.type.name !== 'hardBreak' && parent!.type.allowsMarkType(state.schema.marks[mark]!)) shades.add(shadeIn(node.marks))
    })
  }
  return shades.size > 1 ? undefined : [...shades][0] ?? 'none'
}
