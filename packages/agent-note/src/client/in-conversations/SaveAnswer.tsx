/** Below an agent's answer: keeps it as a note of the user's own. */
import { useContext, useSyncExternalStore } from 'react'
import { IconCheckOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import { ApiError, Glyph, failureText } from 'dsh-plugin-md-editor/client'
import { newNotePath } from '../../both/contract.ts'
import type { NoteApi } from '../api.ts'
import { noteIo } from '../api.ts'
import { Store } from '../../../../md-comments/src/shared-with-plugins/client/store.ts'
import { Over } from '../../../../quick-chat/src/client/chat-box/over.ts'

export type Saved = { readonly state: 'saving' } | { readonly state: 'saved'; readonly path: string } | { readonly state: 'failed'; readonly cause: unknown }

/** An answer to keep, and the conversation it is from. */
export interface Answer {
  readonly id: string
  readonly text: string
  readonly source: { readonly session: string; readonly title: string }
}

/** The answers that were saved on this page, so that each can say so wherever it is shown. */
export class SavedAnswers extends Store<ReadonlyMap<string, Saved>> {
  readonly #api: Pick<NoteApi, 'list' | 'changeMargin'>

  constructor(api: Pick<NoteApi, 'list' | 'changeMargin'>) {
    super(new Map())
    this.#api = api
  }

  async save({ id, text, source }: Answer): Promise<void> {
    const before = this.getSnapshot().get(id)?.state
    if (before === 'saving' || before === 'saved') return
    this.#say(id, { state: 'saving' })
    try {
      const { library } = await this.#api.list('')
      const path = newNotePath(library, '', new Date())
      // Without a version it only creates, so it cannot take the place of another note.
      if (await noteIo(path).write(text.endsWith('\n') ? text : `${text}\n`, undefined) === undefined) throw new ApiError(409, 'EXISTS', `"${path}" exists already`)
      this.#say(id, { state: 'saved', path })
      // The note is there, and only does not say where it is from.
      await this.#api.changeMargin(path, { kind: 'link', source }).catch(() => {})
    } catch (cause: unknown) {
      this.#say(id, { state: 'failed', cause })
    }
  }

  #say(id: string, saved: Saved): void {
    this.set(new Map([...this.getSnapshot(), [id, saved]]))
  }
}

export interface SaveAnswerInjected {
  answers: SavedAnswers
  /** The answer as it was written. Undefined for one without text. */
  answerOf: (messageId: string) => Answer | undefined
  /** Show a note in the notes page; undefined where dsh has no room for one. */
  openNote: () => ((path: string) => void) | undefined
}

const NOTE = <Glyph draw="M4.5 2.5h7a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1M6 5.5h4M6 8h4M6 10.5h2" />

export function SaveAnswer({ messageId, answers, answerOf, openNote, t }: PropsRuntime<'conversation.chat.assistant-actions'> & InjectFace<SaveAnswerInjected> & PropsLocale<'agentNote'>) {
  const all = useSyncExternalStore(answers.subscribe, answers.getSnapshot)
  const saved = all.get(messageId)
  /** Beside a note there is only room for signs, like those of dsh in the same row. */
  const isShort = useContext(Over) !== undefined
  if (saved?.state === 'saved') {
    const { path } = saved
    const open = openNote()
    return (
      <span className="agent-note-saved" role="status">
        <i role="img" aria-label={t('answer.saved')} title={t('answer.saved')}><IconCheckOutlineRegular size={14} /></i>
        {!isShort && <span aria-hidden>{t('answer.saved')}</span>}
        {open && <button type="button" onClick={() => { open(path) }}>{t('answer.open')}</button>}
      </span>
    )
  }
  const isSaving = saved?.state === 'saving'
  return (
    <span className="agent-note-saved">
      <button
        type="button"
        title={t('answer.save')}
        aria-label={isShort ? t('answer.save') : undefined}
        disabled={isSaving}
        onClick={() => {
          const answer = answerOf(messageId)
          if (answer !== undefined) void answers.save(answer)
        }}
      >
        {NOTE}
        {!isShort && <span>{t(isSaving ? 'answer.saving' : 'answer.save')}</span>}
      </button>
      {saved?.state === 'failed' && <span role="alert">{failureText(saved.cause, t)}</span>}
    </span>
  )
}
