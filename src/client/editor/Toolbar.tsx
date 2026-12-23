/** Formatting controls. Typing Markdown does most of the same: `# `, `- `, `[ ] `, `> `, three backticks. */
import { useState, type ReactNode } from 'react'
import {
  Button, IconChecklistOutlineRegular, IconChevronDownOutlineRegular, IconLinkOutlineRegular, Input, Menu, type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useEditorState, type Editor } from '@tiptap/react'
import type { NoteKey, Translate } from '../locales.ts'
import { canOpen, openAddress, typedAddress } from './links.ts'

type Style = 'text' | 'heading1' | 'heading2' | 'heading3' | 'quote' | 'code'
type Commands = ReturnType<Editor['chain']>

/** Block styles in menu order. Each command starts from plain text, so styles replace each other. */
const STYLES: readonly { readonly id: Style; readonly apply: (chain: Commands) => Commands }[] = [
  { id: 'heading1', apply: chain => chain.clearNodes().setHeading({ level: 1 }) },
  { id: 'heading2', apply: chain => chain.clearNodes().setHeading({ level: 2 }) },
  { id: 'heading3', apply: chain => chain.clearNodes().setHeading({ level: 3 }) },
  { id: 'text', apply: chain => chain.clearNodes() },
  { id: 'quote', apply: chain => chain.clearNodes().setBlockquote() },
  { id: 'code', apply: chain => chain.clearNodes().setCodeBlock() },
]

/** Table changes that leave a table Markdown can write: its first row is always the header. */
const TABLE: readonly { readonly id: NoteKey; readonly apply: (chain: Commands) => Commands; readonly body?: boolean }[] = [
  { id: 'table.rowAbove', apply: chain => chain.addRowBefore(), body: true },
  { id: 'table.rowBelow', apply: chain => chain.addRowAfter() },
  { id: 'table.columnLeft', apply: chain => chain.addColumnBefore() },
  { id: 'table.columnRight', apply: chain => chain.addColumnAfter() },
  { id: 'table.deleteRow', apply: chain => chain.deleteRow(), body: true },
  { id: 'table.deleteColumn', apply: chain => chain.deleteColumn() },
  { id: 'table.delete', apply: chain => chain.deleteTable() },
]

export function Toolbar({ editor, t }: { editor: Editor; t: Translate }) {
  const [menu, setMenu] = useState<'style' | 'table'>()
  const [link, setLink] = useState<string>()
  const at = useEditorState({
    editor,
    selector: ({ editor }) => ({
      style: styleAt(editor),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      link: editor.isActive('link'),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
      taskList: editor.isActive('taskList'),
      table: editor.isActive('table'),
      header: editor.isActive('tableHeader'),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  })
  const run = (command: (chain: Commands) => Commands): void => { command(editor.chain().focus()).run() }
  /** Menus hand focus back to their button once they close, so the text gets it after that. */
  const pick = (command: (chain: Commands) => Commands): void => {
    setMenu(undefined)
    command(editor.chain()).run()
    requestAnimationFrame(() => { editor.commands.focus() })
  }
  const tool = (label: NoteKey, icon: ReactNode, onClick: () => void, state: { active?: boolean; disabled?: boolean } = {}) => (
    <button
      type="button"
      title={t(label)}
      aria-label={t(label)}
      aria-pressed={state.active}
      disabled={state.disabled}
      // The text keeps its focus and selection.
      onMouseDown={(event) => { event.preventDefault() }}
      onClick={onClick}
    >
      {icon}
    </button>
  )
  const tableItems = TABLE.map((item): MenuEntry => ({
    id: item.id, label: t(item.id), disabled: item.body === true && at.header, danger: item.id === 'table.delete',
  }))

  return (
    <div className="agent-note-tools" role="toolbar" aria-label={t('editor.tools')}>
      <Menu
        open={menu === 'style'}
        portal
        anchor={(
          <button type="button" className="agent-note-style" aria-haspopup="menu" aria-expanded={menu === 'style'}
            onMouseDown={(event) => { event.preventDefault() }} onClick={() => { setMenu(menu === 'style' ? undefined : 'style') }}>
            {t(`style.${at.style}`)}
            <IconChevronDownOutlineRegular size={12} />
          </button>
        )}
        items={STYLES.map(({ id }) => ({ id, label: <span className="agent-note-style-name" data-style={id}>{t(`style.${id}`)}</span> }))}
        selectedId={at.style}
        onSelect={(id) => { pick(chain => STYLES.find(style => style.id === id)?.apply(chain) ?? chain) }}
        onClose={() => { setMenu(undefined) }}
      />
      <span role="separator" />
      {tool('tool.bold', <b>B</b>, () => { run(chain => chain.toggleBold()) }, { active: at.bold })}
      {tool('tool.italic', <i>I</i>, () => { run(chain => chain.toggleItalic()) }, { active: at.italic })}
      {tool('tool.strike', <s>S</s>, () => { run(chain => chain.toggleStrike()) }, { active: at.strike })}
      {tool('tool.code', <Glyph draw="M5 4.5 1.5 8 5 11.5M11 4.5 14.5 8 11 11.5M9.2 3.5l-2.4 9" />, () => { run(chain => chain.toggleCode()) }, { active: at.code })}
      {tool('tool.link', <IconLinkOutlineRegular size={16} />, () => {
        setLink(link === undefined ? (editor.getAttributes('link').href as string | undefined) ?? '' : undefined)
      }, { active: at.link })}
      <span role="separator" />
      {tool('tool.bullets', <Glyph draw="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" />, () => { run(chain => chain.toggleBulletList()) }, { active: at.bulletList })}
      {tool('tool.numbers', <Glyph draw="M7 4h7M7 8h7M7 12h7M2 2.8l1-.6v3.6M2 9.8c.3-.9 1.9-.8 1.9.2 0 .8-1.9 1.4-1.9 2.4H4" />, () => { run(chain => chain.toggleOrderedList()) }, { active: at.orderedList })}
      {tool('tool.tasks', <IconChecklistOutlineRegular size={16} />, () => { run(chain => chain.toggleTaskList()) }, { active: at.taskList })}
      <Menu
        open={menu === 'table'}
        portal
        anchor={tool('tool.table', <Glyph draw="M2 3.5h12v9H2zM2 6.5h12M6 3.5v9M10 3.5v9" />, () => {
          if (at.table) setMenu(menu === 'table' ? undefined : 'table')
          else run(chain => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))
        }, { active: at.table })}
        items={tableItems}
        onSelect={(id) => { pick(chain => TABLE.find(item => item.id === id)?.apply(chain) ?? chain) }}
        onClose={() => { setMenu(undefined) }}
      />
      <span role="separator" />
      {tool('tool.undo', <Glyph draw="M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6" />, () => { run(chain => chain.undo()) }, { disabled: !at.canUndo })}
      {tool('tool.redo', <Glyph draw="m10.5 3 3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h4" />, () => { run(chain => chain.redo()) }, { disabled: !at.canRedo })}
      {link !== undefined && (
        <LinkForm
          href={link}
          linked={at.link}
          onApply={href => applyLink(editor, href)}
          onClose={() => { setLink(undefined); editor.commands.focus() }}
          t={t}
        />
      )}
    </div>
  )
}

function LinkForm({ href, linked, onApply, onClose, t }: {
  href: string
  linked: boolean
  /** @returns whether the address can be used. */
  onApply: (href: string) => boolean
  onClose: () => void
  t: Translate
}) {
  const [draft, setDraft] = useState(href)
  const [refused, setRefused] = useState(false)
  return (
    <form
      className="agent-note-link"
      onSubmit={(event) => {
        event.preventDefault()
        // An address that was already there may be relative on purpose.
        if (onApply(draft === href ? href : typedAddress(draft))) onClose()
        else setRefused(true)
      }}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}
    >
      <Input
        autoFocus
        value={draft}
        placeholder="https://"
        aria-label={t('link.address')}
        aria-invalid={refused}
        onChange={(event) => { setDraft(event.target.value); setRefused(false) }}
      />
      <Button type="submit" size="sm" variant="primary" disabled={draft.trim() === ''}>{t('link.apply')}</Button>
      {linked && canOpen(href) && <Button size="sm" variant="outline" onClick={() => { openAddress(href) }}>{t('link.open')}</Button>}
      {linked && <Button size="sm" variant="outline" onClick={() => { onApply(''); onClose() }}>{t('link.remove')}</Button>}
      {refused && <span role="alert">{t('link.refused')}</span>}
    </form>
  )
}

/** Link the selection, or the whole link the caret is in, or insert the address itself. */
function applyLink(editor: Editor, href: string): boolean {
  const chain = editor.chain().focus().extendMarkRange('link')
  if (href === '') return chain.unsetLink().run()
  if (!editor.state.selection.empty || editor.isActive('link')) return chain.setLink({ href }).run()
  // Checked by the link extension, which refuses addresses that run scripts.
  if (!editor.can().setLink({ href })) return false
  return editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
}

function styleAt(editor: Editor): Style {
  if (editor.isActive('codeBlock')) return 'code'
  if (editor.isActive('heading')) return `heading${Math.min(3, editor.getAttributes('heading').level as number) as 1 | 2 | 3}`
  return editor.isActive('blockquote') ? 'quote' : 'text'
}

/** Toolbar glyphs dsh has no icon for, drawn on its 16px grid. */
function Glyph({ draw }: { draw: string }) {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={draw} />
    </svg>
  )
}
