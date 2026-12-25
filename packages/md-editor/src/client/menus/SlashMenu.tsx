/** The menu that typing `/` opens at the caret. The text keeps the focus, so typing goes on narrowing the menu. */
import { useEffect, useRef } from 'react'
import { MenuSurface } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Extension, type AnyExtension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { ReactRenderer, type Editor } from '@tiptap/react'
import { Suggestion, SuggestionPluginKey, exitSuggestion, type SuggestionOptions, type SuggestionProps } from '@tiptap/suggestion'
import type { Translate } from '../locales.ts'
import { BlockIcon } from './BlockIcon.tsx'
import { blocksFor, isAlready, isTyping, slashAt, type Block } from './blocks.ts'

export function slashMenu({ onPicture, t }: { onPicture: (() => void) | undefined; t: Translate }): AnyExtension {
  return Extension.create({
    name: 'slashMenu',
    // While the menu is open, its keys come before the same keys in lists and tables.
    priority: 1000,
    // Its keys go wherever the focus went, so there would be no way to close it. Another window leaves it where it is.
    onBlur() {
      const { view } = this.editor
      if (isOpen(this.editor as Editor) && document.activeElement !== view.dom) exitSuggestion(view)
    },
    addProseMirrorPlugins() {
      const { editor } = this
      return [Suggestion<Block, Block>({
        editor: editor as Editor,
        decorationClass: 'md-editor-slash-text',
        findSuggestionMatch: ({ $position }) => slashAt($position, editor.view.composing),
        allow: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          return $from.parent.type.spec.code !== true && !$from.marks().some(mark => mark.type.name === 'code')
        },
        // Documents are full of paths. The caret can pass one, or stop at it for a line break, without a menu in the way.
        shouldShow: ({ transaction }) => isTyping(transaction) || isOpen(editor as Editor),
        command: ({ editor, range, props: block }) => {
          // Undoing it brings back what was typed, not the text before that.
          const chain = editor.chain().focus().command(({ tr }) => { closeHistory(tr); return true }).deleteRange(range)
          ;(block.apply === undefined || isAlready(block, editor.state.selection.$from) ? chain : block.apply(chain)).run()
          if (block.apply === undefined) onPicture?.()
        },
        render: () => menuOf(editor as Editor, onPicture !== undefined, t),
      })]
    },
  })
}

const isOpen = (editor: Editor): boolean => (SuggestionPluginKey.getState(editor.state) as { active: boolean } | undefined)?.active === true

function menuOf(editor: Editor, hasPictures: boolean, t: Translate): ReturnType<NonNullable<SuggestionOptions<Block, Block>['render']>> {
  let menu: ReactRenderer<unknown, SlashListProps> | undefined
  let unmount: (() => void) | undefined
  let blocks: readonly Block[] = []
  let at = 0
  let query: string | undefined
  let pick: (block: Block) => void = () => {}

  const point = (index: number): void => {
    at = index
    menu?.updateProps({ blocks, at })
    const active = blocks[at]
    if (active === undefined) editor.view.dom.removeAttribute('aria-activedescendant')
    else editor.view.dom.setAttribute('aria-activedescendant', rowId(active))
  }
  const update = (props: SuggestionProps<Block, Block>): void => {
    pick = props.command
    if (props.query === query) return
    query = props.query
    blocks = blocksFor(query, { inTable: editor.isActive('table'), hasPictures })
    point(0)
  }
  return {
    onStart: (props) => {
      menu = new ReactRenderer<unknown, SlashListProps>(SlashList, {
        editor, className: 'md-editor-slash', props: { blocks, at, onPick: (block: Block) => { pick(block) }, onPoint: point, t },
      })
      update(props)
      unmount = props.mount(menu.element)
    },
    onUpdate: update,
    onKeyDown: ({ event }) => {
      const active = blocks[at]
      if (active === undefined || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
      switch (event.key) {
        case 'ArrowDown': point((at + 1) % blocks.length); return true
        case 'ArrowUp': point((at + blocks.length - 1) % blocks.length); return true
        case 'Enter':
        case 'Tab': pick(active); return true
        // It closes the menu, and nothing around the document.
        case 'Escape': event.stopPropagation(); return true
        default: return false
      }
    },
    onExit: () => {
      unmount?.()
      menu?.destroy()
      menu = undefined
      query = undefined
      editor.view.dom.removeAttribute('aria-activedescendant')
    },
  }
}

interface SlashListProps extends Record<string, unknown> {
  readonly blocks: readonly Block[]
  /** Which of them Enter picks. */
  readonly at: number
  readonly onPick: (block: Block) => void
  readonly onPoint: (index: number) => void
  readonly t: Translate
}

function SlashList({ blocks, at, onPick, onPoint, t }: SlashListProps) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }) }, [blocks, at])
  if (blocks.length === 0) return null
  return (
    <MenuSurface className="md-editor-slash-menu" onMouseDown={(event) => { event.preventDefault() }}>
      <div role="listbox" aria-label={t('slash.label')}>
        {blocks.map((block, index) => (
          <button
            key={block.id}
            ref={index === at ? active : undefined}
            id={rowId(block)}
            type="button"
            role="option"
            aria-selected={index === at}
            tabIndex={-1}
            onClick={() => { onPick(block) }}
            // Rows that scroll under a resting pointer must not take the highlight from the keyboard.
            onMouseMove={index === at ? undefined : () => { onPoint(index) }}
          >
            <span aria-hidden><BlockIcon id={block.id} /></span>
            {t(block.id)}
            {block.typed !== undefined && <kbd aria-hidden>{block.typed}</kbd>}
          </button>
        ))}
      </div>
    </MenuSurface>
  )
}

const rowId = (block: Block): string => `md-editor-slash-${block.id}`
