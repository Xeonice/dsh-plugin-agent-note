/** Formatting controls. Typing Markdown does most of the same: `# `, `- `, `[ ] `, `> `, three backticks. */
import { useCallback, useState, type ReactNode } from 'react'
import { Button, IconChevronDownOutlineRegular, IconLinkOutlineRegular, Input, Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useEditorState, type Editor } from '@tiptap/react'
import type { EditorKey, Translate } from '../locales.ts'
import { Glyph } from '../../shared-with-plugins/client/Glyph.tsx'
import { BlockIcon } from './BlockIcon.tsx'
import { BLOCKS, type Commands } from './blocks.ts'
import { ColorMenu } from './ColorMenu.tsx'
import { canOpen, openAddress, typedAddress } from '../editor/links.ts'

const STYLES = BLOCKS.filter(block => block.id.startsWith('style.'))

/** Table changes that leave a table Markdown can write: its first row is always the header. */
const TABLE: readonly { readonly id: EditorKey; readonly apply: (chain: Commands) => Commands; readonly body?: boolean }[] = [
  { id: 'table.rowAbove', apply: chain => chain.addRowBefore(), body: true },
  { id: 'table.rowBelow', apply: chain => chain.addRowAfter() },
  { id: 'table.columnLeft', apply: chain => chain.addColumnBefore() },
  { id: 'table.columnRight', apply: chain => chain.addColumnAfter() },
  { id: 'table.deleteRow', apply: chain => chain.deleteRow(), body: true },
  { id: 'table.deleteColumn', apply: chain => chain.deleteColumn() },
  { id: 'table.delete', apply: chain => chain.deleteTable() },
]

export function Toolbar({ editor, onPicture, t }: {
  editor: Editor
  /** Let the user choose pictures to put at the caret. Absent when none can be added. */
  onPicture: (() => void) | undefined
  t: Translate
}) {
  const [menu, setMenu] = useState<'style' | 'table' | 'color'>()
  const closeMenu = useCallback(() => { setMenu(undefined) }, [])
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
      // Nothing in code is a sign.
      isCode: editor.state.selection.$from.parent.type.spec.code === true,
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
  const apply = (id: EditorKey) => (chain: Commands): Commands => BLOCKS.find(block => block.id === id)?.apply?.(chain) ?? chain
  const tool = (label: EditorKey, icon: ReactNode, onClick: () => void, state: { active?: boolean; disabled?: boolean } = {}) => (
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
    <div className="md-editor-tools" role="toolbar" aria-label={t('editor.tools')}>
      <Menu
        open={menu === 'style'}
        portal
        anchor={(
          <button type="button" className="md-editor-style" aria-haspopup="menu" aria-expanded={menu === 'style'}
            onMouseDown={(event) => { event.preventDefault() }} onClick={() => { setMenu(menu === 'style' ? undefined : 'style') }}>
            {/* As wide as the widest, so that the tools stay where they are while the caret moves. */}
            <span className="md-editor-styles">{STYLES.map(({ id }) => <span key={id} data-now={id === at.style || undefined}>{t(id)}</span>)}</span>
            <IconChevronDownOutlineRegular size={12} />
          </button>
        )}
        items={STYLES.map(({ id }) => ({ id, label: <span className="md-editor-style-name" data-style={id}>{t(id)}</span> }))}
        selectedId={at.style}
        onSelect={(id) => { pick(apply(id as EditorKey)) }}
        onClose={() => { setMenu(undefined) }}
      />
      <span role="separator" />
      {tool('tool.bold', <b>B</b>, () => { run(chain => chain.toggleBold()) }, { active: at.bold, disabled: at.isCode })}
      {tool('tool.italic', <i>I</i>, () => { run(chain => chain.toggleItalic()) }, { active: at.italic, disabled: at.isCode })}
      {tool('tool.strike', <s>S</s>, () => { run(chain => chain.toggleStrike()) }, { active: at.strike, disabled: at.isCode })}
      <ColorMenu editor={editor} open={menu === 'color'} onToggle={() => { setMenu(menu === 'color' ? undefined : 'color') }} onClose={closeMenu} t={t} />
      {tool('tool.code', <Glyph draw="M5 4.5 1.5 8 5 11.5M11 4.5 14.5 8 11 11.5M9.2 3.5l-2.4 9" />, () => { run(chain => chain.toggleCode()) }, { active: at.code, disabled: at.isCode })}
      {tool('tool.link', <IconLinkOutlineRegular size={16} />, () => {
        setLink(link === undefined ? (editor.getAttributes('link').href as string | undefined) ?? '' : undefined)
      }, { active: at.link, disabled: at.isCode })}
      <span role="separator" />
      {tool('tool.bullets', <BlockIcon id="tool.bullets" />, () => { run(apply('tool.bullets')) }, { active: at.bulletList })}
      {tool('tool.numbers', <BlockIcon id="tool.numbers" />, () => { run(apply('tool.numbers')) }, { active: at.orderedList })}
      {tool('tool.tasks', <BlockIcon id="tool.tasks" />, () => { run(apply('tool.tasks')) }, { active: at.taskList })}
      <Menu
        open={menu === 'table'}
        portal
        anchor={tool('tool.table', <BlockIcon id="tool.table" />, () => {
          if (at.table) setMenu(menu === 'table' ? undefined : 'table')
          else run(apply('tool.table'))
        }, { active: at.table })}
        items={tableItems}
        onSelect={(id) => { pick(chain => TABLE.find(item => item.id === id)?.apply(chain) ?? chain) }}
        onClose={() => { setMenu(undefined) }}
      />
      {onPicture && tool('tool.image', <BlockIcon id="tool.image" />, onPicture)}
      <span role="separator" />
      <span className="md-editor-together">
        {tool('tool.undo', <Glyph draw="M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6" />, () => { run(chain => chain.undo()) }, { disabled: !at.canUndo })}
        {tool('tool.redo', <Glyph draw="m10.5 3 3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h4" />, () => { run(chain => chain.redo()) }, { disabled: !at.canRedo })}
      </span>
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
      className="md-editor-link"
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
  // Checked by the link extension, which refuses addresses that run scripts. Asked before any chain is begun:
  // `focus()` moves the caret into the document even if the chain is never run, away from the address to be corrected.
  if (href !== '' && !editor.can().setLink({ href })) return false
  const chain = editor.chain().focus()
  if (href === '') return chain.extendMarkRange('link').unsetLink().run()
  if (!editor.state.selection.empty || editor.isActive('link')) return chain.extendMarkRange('link').setLink({ href }).run()
  return chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
}

function styleAt(editor: Editor): EditorKey {
  if (editor.isActive('codeBlock')) return 'style.code'
  if (editor.isActive('heading')) return `style.heading${Math.min(3, editor.getAttributes('heading').level as number) as 1 | 2 | 3}`
  return editor.isActive('blockquote') ? 'style.quote' : 'style.text'
}
