/** A note of the user's in a message they have sent. Its file is named by date, so this says its title instead. */
import { useContext, useEffect } from 'react'
import { ReferenceChip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { UserTextNodeProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Over } from 'dsh-plugin-quick-chat/client'
import { titleIn } from '../begun.ts'
import type { Library } from '../library.ts'
import { OPENS_ITSELF } from '../../../../quick-chat/src/shared-with-plugins/client/opens-itself.ts'

/** Read the library when a note is not in it: the page may not have done so yet, or not since the note is there. */
export function useMissing(title: string | undefined, refresh: Library['refresh']): void {
  useEffect(() => { if (title === undefined) void refresh() }, [])
}

export interface NoteNameInjected {
  refresh: Library['refresh']
  openNote: () => ((path: string) => void) | undefined
  hooks: { library: Library }
}

export function NoteName({ node: { data: { path, gap } }, interactive, useLibrary, refresh, openNote, t }: UserTextNodeProps<'agentNoteName'> & InjectFace<NoteNameInjected> & PropsLocale<'agentNote'>) {
  const title = useLibrary(titleIn(path))
  useMissing(title, refresh)
  const open = openNote()
  const isBeside = useContext(Over) === path
  // Over the note, every message starts with it.
  if (isBeside && gap !== undefined) return undefined
  return (
    <>
      {/* Tells it from dsh's own, which show files where there is no room for that over a note. */}
      <span {...{ [OPENS_ITSELF]: '' }}>
        <ReferenceChip
          appearance="file"
          label={title === undefined ? path.split(/[\\/]/).at(-1)! : title || t('chat.untitled')}
          title={path}
          {...interactive && open !== undefined ? { onActivate: () => { open(path) } } : {}}
        />
      </span>
      {gap}
    </>
  )
}
