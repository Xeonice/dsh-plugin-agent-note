/** A code block as it is shown: a bar with its language and a button to copy it, and below that the code. */
import { useEffect, useRef, useState } from 'react'
import { IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconCopyOutlineRegular, Menu, writeClipboard, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { Translate } from '../locales.ts'
import { copyBlock } from './code.ts'
import { languageOf, withLanguage } from '../markdown/fences.ts'
import { LANGUAGES } from './Grammars.tsx'
import type { Language } from './languages.ts'

/** Those most documents are about, ahead of the others. */
const COMMON = ['javascript', 'typescript', 'python', 'shellscript', 'json', 'html', 'css', 'sql', 'yaml', 'markdown']

const PLAIN = 'plain'

export const codeView = (t: Translate): NodeViewRenderer =>
  ReactNodeViewRenderer(props => <CodeBlock {...props} t={t} />, { contentDOMElementTag: 'code' })

function CodeBlock({ node, editor, getPos, updateAttributes, t }: ReactNodeViewProps & { t: Translate }) {
  const info = (node.attrs.language as string | null) ?? ''
  const language = LANGUAGES.of(info)
  const name = language === 'plain' ? t('code.plain') : language?.name ?? languageOf(info)
  const { isEditable, isHere } = useEditorState({
    editor,
    selector: ({ editor: { isEditable, state: { selection: { $from } } } }) => ({ isEditable, isHere: $from.depth > 0 && $from.before() === getPos() }),
  })
  // Tab leaves the text for what comes next in the page. That is to be the bar of this block, and not those of all others.
  const tabIndex = isHere || !isEditable ? 0 : -1
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const timer = copied ? setTimeout(() => { setCopied(false) }, 1000) : undefined
    return () => { clearTimeout(timer) }
  }, [copied])
  const copy = async (): Promise<void> => { setCopied(copyBlock(editor.view, node) || await writeClipboard(node.textContent)) }
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wasWriting = useRef(false)

  /** @param goesOn whether to go on in the document, where the caret still is. */
  const close = (goesOn = wasWriting.current): void => {
    setOpen(false)
    setQuery('')
    if (goesOn) requestAnimationFrame(() => { editor.view.focus() })
  }
  const word = query.trim()
  const plain = { id: PLAIN, label: t('code.plain') }
  // It is no language of dsh, so it has to be found here: by its name, and by what a fence says for it.
  const [asked, label] = [word.toLowerCase(), plain.label.toLowerCase()]
  const isPlain = LANGUAGES.of(word) === 'plain' || asked === label
  const items: MenuEntry[] = [
    ...isPlain ? [plain] : [],
    ...word !== '' ? [] : [...COMMON.map(id => entryOf(LANGUAGES.all.find(language => language.id === id)!)), { type: 'separator' as const, id: 'line' }],
    ...LANGUAGES.find(word).filter(({ id }) => word !== '' || !COMMON.includes(id)).map(entryOf),
    ...!isPlain && label.includes(asked) ? [plain] : [],
    // dsh has no colours for it, but the file can say it, and other programs may know it.
    ...isPlain || LANGUAGES.of(word) !== undefined ? [] : [{ id: `other:${word}`, label: t('code.other', { word }) }],
  ]
  const choose = (id: string): void => {
    const word = id.startsWith('other:') ? id.slice('other:'.length) : LANGUAGES.all.find(language => language.id === id)?.word ?? ''
    updateAttributes({ language: withLanguage(info, word) || null })
    // Also for whoever has only read so far: the next key may be the one to undo this.
    close(true)
  }

  return (
    <NodeViewWrapper className="md-editor-code">
      <div className="md-editor-code-bar" contentEditable={false}>
        {!isEditable ? <span>{name}</span> : (
          <Menu
            open={open}
            portal
            listClassName="md-editor-languages"
            anchor={(
              <button
                type="button"
                tabIndex={tabIndex}
                title={t('code.language')}
                aria-label={t('code.is', { name })}
                aria-haspopup="menu"
                aria-expanded={open}
                // The text keeps its focus and selection.
                onMouseDown={(event) => { event.preventDefault() }}
                onClick={() => {
                  wasWriting.current = editor.isFocused
                  if (open) close()
                  else setOpen(true)
                }}
              >
                <span>{name}</span>
                <IconChevronDownOutlineRegular size={12} />
              </button>
            )}
            search={{ label: t('code.search'), value: query, onChange: setQuery }}
            items={items}
            {...language !== undefined && { selectedId: language === 'plain' ? PLAIN : language.id }}
            onSelect={choose}
            onClose={() => { close() }}
          />
        )}
        <button type="button" tabIndex={tabIndex} className="md-editor-icon" title={t(copied ? 'code.copied' : 'code.copy')} aria-label={t(copied ? 'code.copied' : 'code.copy')}
          onMouseDown={(event) => { event.preventDefault() }} onClick={() => { void copy() }}>
          {copied ? <IconCheckOutlineRegular size={14} /> : <IconCopyOutlineRegular size={14} />}
        </button>
      </div>
      <NodeViewContent<'pre'> as="pre" />
    </NodeViewWrapper>
  )
}

/** With the short form that people type, such as `js`, where there is one. */
function entryOf({ id, name, words }: Language): MenuEntry {
  const short = words.find(word => word.length < name.length - 1)
  return { id, label: <span className="md-editor-language"><span>{name}</span>{short !== undefined && <small>{short}</small>}</span> }
}
