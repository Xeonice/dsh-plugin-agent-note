/** What an agent does with the comments on a file, as one row in its conversation: which file, and what became of it. */
import type { MouseEvent } from 'react'
import { DisclosureRow, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import { readCall } from './call.ts'
import { nameOf } from '../sending/file-message.ts'
import { COMMENT } from '../../shared-with-plugins/client/icons.tsx'

export function CallRow({ phase, block, cwd, openFile, useDisclosure, t }: ToolCallViewProps & PropsLocale<'mdComments'>) {
  const { expanded, toggle } = useDisclosure()
  const result = phase === 'result' ? block : undefined
  const state = result === undefined ? 'running' : result.isError ? 'failed' : 'done'
  const { doing, path, outcome, left } = readCall(block.args, result?.meta, cwd)
  // Of an answer, what the agent has said matters. The rest is what it was told.
  const said = state === 'done' && doing === 'reply' ? block.args.text('text')
    : result?.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n')
  const detail = state !== 'done' ? undefined
    : doing === 'reply' ? outcome && t(`call.reply.${outcome}`)
    : left !== undefined && left > 0 ? t('call.list.left', { count: left }) : undefined
  const isExpandable = said !== undefined && said !== ''
  // The name of the file stands where the language has it.
  const [before = '', after = ''] = t(`call.${doing}.${state}`, { name: '\0' }).split('\0')
  return (
    <DisclosureRow
      icon={COMMENT}
      title={before}
      open={expanded && isExpandable}
      expandable={isExpandable}
      onToggle={toggle}
      running={state === 'running'}
      expandOnRowClick
      keepContentWhenOpen
      collapsedContent={(
        <>
          {path === undefined || state !== 'done' ? <TextShimmer className="md-comments-call-name">{path === undefined ? t('call.someFile') : nameOf(path)}</TextShimmer> : (
            <button
              type="button"
              className="md-comments-call-name"
              title={path}
              onClick={(event: MouseEvent) => { event.stopPropagation(); openFile(path) }}
              // The row would take the key for itself.
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
            >
              {nameOf(path)}
            </button>
          )}
          {after !== '' && <TextShimmer className="md-comments-call-rest">{after}</TextShimmer>}
          {detail !== undefined && <span className="md-comments-call-detail">{detail}</span>}
        </>
      )}
    >
      <p className="md-comments-call-body" data-failed={state === 'failed' ? '' : undefined}>{said}</p>
    </DisclosureRow>
  )
}
