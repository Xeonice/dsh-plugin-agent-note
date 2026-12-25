/** What an agent does with notes, as one row each in its conversation: which note, and what became of it. */
import { createContext, useContext, useMemo, type MouseEvent } from 'react'
import { DiffBlock, DisclosureRow, IconSparkleRegular, TextShimmer, diffTotals, type DiffBlockLabels, type DiffHunk } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { Translate } from '../locales.ts'
import { isKeptByAgents } from '../library.ts'
import { noteCall, onRecord, type Doing } from './note-call.ts'
import type { TalkKey } from '../talk-locales.ts'

/** The note a conversation is beside. Others open in the place of that one there, as there is no sidebar to open them in. */
export const BesideNote = createContext<string | undefined>(undefined)

export interface NoteCardInjected {
  /** Title of a note as far as this page knows it. */
  titleOf: (path: string) => string | undefined
  openNote: () => ((path: string) => void) | undefined
  diffLabels: () => DiffBlockLabels
}

const OUTCOMES: Partial<Record<string, TalkKey>> = { changed: 'card.reply.changed', declined: 'card.reply.declined', question: 'card.reply.question' }

/** The note or the folder an agent does something with, in a sentence about that. */
export function nameIn(doing: Doing, title: string | undefined, t: Translate): string {
  const isFolder = doing === 'newFolder' || doing === 'renameFolder' || doing === 'deleteFolder'
  return title === undefined ? isFolder ? '' : t('card.someNote') : t(isFolder ? 'card.folder' : 'card.note', { title })
}

export function NoteCard({ toolName, phase, block, cwd, openFile, useDisclosure, titleOf, openNote, diffLabels, t }: ToolCallViewProps & InjectFace<NoteCardInjected> & PropsLocale<'agentNote'>) {
  const { expanded, toggle } = useDisclosure()
  const isBeside = useContext(BesideNote) !== undefined
  const result = phase === 'result' ? block : undefined
  const state = result === undefined ? 'running' : result.isError ? 'failed' : 'done'
  const record = onRecord(result?.meta)
  const { doing, path, title } = noteCall(toolName, block.args, record, cwd, titleOf)
  const { args } = block
  const isDone = state === 'done'
  const diffs = useMemo<DiffHunk[]>(() => {
    if (!isDone || doing !== 'edit' && doing !== 'write') return []
    const [before, after] = doing === 'edit' ? [args.text('old_string') ?? '', args.text('new_string')] : [null, args.text('content')]
    return after === undefined ? [] : [{ path: title ?? '', oldText: before, newText: after }]
  }, [args, doing, isDone, title])
  // What a text said before it was replaced as a whole is not known here.
  const totals = useMemo(() => doing === 'edit' && diffs.length > 0 ? diffTotals(diffs) : undefined, [diffs, doing])
  const said = isDone && (doing === 'reply' || doing === 'ask') ? args.text('text') : undefined
  const output = (state === 'failed' || doing === 'list' || doing === 'comments') && result !== undefined ? result.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n') : ''

  const isExpandable = diffs.length > 0 || (said ?? output) !== ''
  const outcome = OUTCOMES[args.text('outcome') ?? '']
  const detail = !isDone ? undefined
    : doing === 'reply' && outcome !== undefined ? t(outcome)
    : doing === 'list' && record.total !== undefined ? t('card.list.count', { count: record.total })
    : doing === 'renameFolder' ? t('card.renameFolder.to', { name: args.text('name') ?? '' })
    : doing === 'deleteFolder' && record.count !== undefined && record.count > 0 ? t('card.deleteFolder.count', { count: record.count }) : undefined
  const open = isDone && path !== undefined ? !isBeside && isKeptByAgents(path) ? openFile : openNote() : undefined

  // The name of the note stands where the language has it.
  const [before = '', after] = t(`card.${doing}.${state}`, { note: '\0' }).split('\0')
  const name = nameIn(doing, title, t)
  return (
    <DisclosureRow
      icon={<IconSparkleRegular size={14} />}
      title={before}
      open={expanded && isExpandable}
      expandable={isExpandable}
      onToggle={toggle}
      running={state === 'running'}
      expandOnRowClick
      keepContentWhenOpen
      collapsedContent={(
        <>
          {after !== undefined && (open === undefined || path === undefined ? <TextShimmer className="agent-note-card-name">{name}</TextShimmer> : (
            <button
              type="button"
              className="agent-note-card-name"
              title={path}
              onClick={(event: MouseEvent) => { event.stopPropagation(); open(path) }}
              // The row would take the key for itself.
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
            >
              {name}
            </button>
          ))}
          {after !== undefined && after !== '' && <TextShimmer className="agent-note-card-rest">{after}</TextShimmer>}
          {detail !== undefined && <span className="agent-note-card-detail">{detail}</span>}
          {totals !== undefined && <span className="agent-note-card-totals"><ins>+{totals.added}</ins> <del>−{totals.removed}</del></span>}
        </>
      )}
    >
      {diffs.length > 0 ? <DiffBlock diffs={diffs} labels={diffLabels()} maxLines={16} className="agent-note-card-body" />
        : <p className="agent-note-card-body" data-failed={state === 'failed' ? '' : undefined}>{said ?? output}</p>}
    </DisclosureRow>
  )
}
