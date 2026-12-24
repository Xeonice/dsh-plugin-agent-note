/** A note of the user's in a message they have sent. Its file is named by date, so this says its title instead. */
import { useContext, useEffect } from 'react'
import { ReferenceChip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { UserTextNodeProps, UserTextRule } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Library, LibraryState } from './library.ts'
import { findMention } from './message.ts'
import { BesideNote } from './ToolCards.tsx'

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface UserTextDataMap {
    /** `gap`: a message starts with it, and this is what is there before the rest. */
    agentNoteName: { readonly path: string; readonly gap?: string }
  }
}

export const noteNames: UserTextRule<'agentNoteName'> = {
  id: 'agentNoteName',
  // Before dsh's own rule for files.
  order: 20,
  match(text, from) {
    const found = findMention(text, from)
    if (found === undefined) return undefined
    const { path, start, end } = found
    const gap = start === 0 ? /^\s+(?=\S)/.exec(text.slice(end))?.[0] : undefined
    return { id: 'agentNoteName', start, end: end + (gap?.length ?? 0), data: { path, ...gap === undefined ? {} : { gap } } }
  },
}

/** Title of a note in what the page knows of the library. */
export const titleIn = (path: string | undefined) => ({ list }: LibraryState): string | undefined => list?.notes.find(row => row.path === path)?.title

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
  const isBeside = useContext(BesideNote) === path
  // Over the note, every message starts with it.
  if (isBeside && gap !== undefined) return undefined
  return (
    <>
      {/* Tells it from dsh's own, which show files where there is no room for that over a note. */}
      <span data-agent-note-name="">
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
