/** The tool agents read and answer comments on files with. */
import type { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ToolArgsError, defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { Refusal } from '../../../../md-editor/src/shared-with-plugins/host/http.ts'
import type { Comments } from '../disk/comments.ts'
import { openFile } from '../files.ts'
import { isSame } from '../../shared-with-plugins/host/record-text.ts'
import { NO_IDS, TOOL } from '../../shared-with-plugins/both/tool.ts'
import type { CallRecord } from '../../both/contract.ts'
import { OUTCOMES, isUnanswered, type Message, type Outcome, type Thread } from '../../shared-with-plugins/both/threads.ts'

/** What each action needs, and what it takes besides. */
const ACTIONS = {
  list: { needs: ['path'], takes: [] },
  reply: { needs: ['path', 'id', 'outcome', 'text'], takes: ['options'] },
} as const satisfies Record<string, { needs: readonly string[]; takes: readonly string[] }>

/** The tool for the comments on notes, which are kept by another plugin. */
const NOTE_TOOL = 'note_comment'

/** What to do about the refusals a model can recover from. */
const NEXT_STEP: Partial<Record<string, string>> = {
  NO_COMMENT: `${TOOL} list returns the open comments with their ids.`,
  RESOLVED: 'Nothing is left to do about it.',
  NOT_MARKDOWN: 'Only Markdown files have comments.',
  OUTSIDE: 'Only files in the workspace have comments.',
  NEWER_FORM: 'Leave them as they are, and tell the user in the conversation what you would have answered.',
  FS_NOT_FOUND: `If it was renamed, call ${TOOL} with the path it has now.`,
}

export function registerCommentTool(ctx: Context, comments: Comments): void {
  /** What a Session has read of the comments, by their ids: a file can have another name by the time it answers. */
  const read = new WeakMap<object, Map<string, readonly Message[]>>()

  const sessionOf = (exec: ToolExecution): { readonly id: SessionId } => {
    const session = exec.agent?.session
    if (session === undefined) throw new ToolArgsError(['comments need a calling agent with a Session'])
    return session
  }

  ctx.tools.register(defineTool({
    name: TOOL,
    description: 'Read and answer the user\'s comments on a Markdown file of the workspace. '
      + `When the user sends you comments, deal with each one, changing the file where it asks for that, and then reply to every one by its id; there is no need to repeat the replies in the conversation. ${NO_IDS} `
      + 'Only the user closes comments. Do not write answers into the text of the file. '
      + 'If you have a question that no comment is about, ask it in the conversation.',
    host: 'independent',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: Object.keys(ACTIONS) as (keyof typeof ACTIONS)[],
        description: 'list (path): the open comments. reply (path, id, outcome, text, options): answer one of them.',
      },
      path: { type: 'string', required: true, description: `The Markdown file. For a note, use ${NOTE_TOOL} if there is one.` },
      id: { type: 'string', description: 'The comment, by the id it came with.' },
      outcome: { type: 'string', enum: [...OUTCOMES], description: 'changed: the file now does what the comment asks. declined: it stays as it is, and text says why. question: the user has to decide first.' },
      text: { type: 'string', description: 'One or two sentences, in the language of the comment. For changed, what you changed.' },
      options: { type: 'array', items: { type: 'string' }, description: 'For a question: 2 to 4 short answers the user can pick from.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          comments: {
            type: 'array',
            description: 'For list.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                passage: { type: 'string', description: 'The text it is about, without Markdown; not there for a comment on the whole file.' },
                heading: { type: 'string', description: 'The heading the passage is under.' },
                turn: { type: 'string', required: true, enum: ['agent', 'user'], description: 'Who has to say something next.' },
                messages: {
                  type: 'array',
                  required: true,
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      by: { type: 'string', required: true, enum: ['user', 'agent'] },
                      text: { type: 'string', required: true },
                      outcome: { type: 'string', enum: [...OUTCOMES] },
                      options: { type: 'array', items: { type: 'string' } },
                    },
                  },
                },
              },
            },
          },
          path: { type: 'string', required: true, description: 'Absolute path of the file.' },
          left: { type: 'integer', required: true, description: 'How many comments on this file still wait for an answer of yours.' },
          elsewhere: { type: 'string', description: 'Another path whose comments may belong to this file, which has no open ones. Only the user can say so, in the page of the file.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderComments(value) }],
      presentationMeta: (_args, { path, left }) => ({ path, left } satisfies CallRecord),
    },
    async execute({ action, path, ...given }, exec) {
      const { needs, takes }: { needs: readonly string[]; takes: readonly string[] } = ACTIONS[action]
      const names = Object.entries(given).flatMap(([name, value]) => value === undefined ? [] : [name])
      if (needs.some(name => name !== 'path' && !names.includes(name)) || names.some(name => !needs.includes(name) && !takes.includes(name))) {
        throw new ToolArgsError([`${action} takes ${needs.join(', ')}${takes.length === 0 ? '' : `, and if needed ${takes.join(', ')}`}`])
      }
      if (path.trim() === '') throw new ToolArgsError(['path must not be empty'])
      const session = sessionOf(exec)
      const seen = read.get(session) ?? new Map<string, readonly Message[]>()
      read.set(session, seen)
      try {
        const { file, root } = await openFile(ctx, session.id, path)
        if (action === 'list') {
          const { threads, stray } = await comments.read(file, root)
          const open = threads.filter(({ resolved }) => resolved !== true)
          for (const { id, messages } of open) {
            // A copy of a file has the same ids, and comments that may have gone on by themselves.
            const before = seen.get(id) ?? []
            seen.set(id, [...before, ...messages.filter(message => !before.some(said => isSame(said, message)))])
          }
          return {
            path: file,
            comments: open.map(commentOf),
            left: open.filter(isUnanswered).length,
            ...open.length > 0 || stray === undefined ? {} : { elsewhere: stray.name },
          }
        }
        // This plugin writes by itself, so a read-only Session has to stop here.
        if (ctx.sandboxPolicy.resolve({ session: exec.agent!.session! }).mode === 'read-only') throw new FsError('this session is read-only, so it cannot answer comments', 'FS_SANDBOX_DENIED')
        const { id = '', outcome, text = '', options = [] } = given
        try {
          const threads = await comments.answer(file, id, { text, outcome: outcome!, options, session: session.id }, seen.get(id) ?? [])
          return { path: file, left: threads.filter(isUnanswered).length }
        } catch (error: unknown) {
          const stray = error instanceof Refusal && error.code === 'NO_COMMENT' ? (await comments.read(file, root)).stray : undefined
          throw stray === undefined ? error : new HarnessError(`${(error as Refusal).message}. ${elsewhereText(stray.name)}`, 'NO_COMMENT', { cause: error })
        }
      } catch (error: unknown) {
        if (error instanceof Refusal && error.code === 'A_NOTE' && ctx.tools.get(NOTE_TOOL) !== undefined) {
          throw new HarnessError(`${error.message}. Read and answer the comments on it with ${NOTE_TOOL}.`, error.code, { cause: error })
        }
        throw explain(error)
      }
    },
  }))
}

/** Tell the model what to do about the refusals it can recover from. dsh reports the code of its own errors only. */
function explain(error: unknown): unknown {
  if (!(error instanceof Refusal || error instanceof FsError)) return error
  const step = NEXT_STEP[error.code]
  if (error instanceof Refusal) return new HarnessError([`${error.message}.`, step].filter(Boolean).join(' '), error.code, { cause: error })
  return step === undefined ? error : new FsError(`${error.message}. ${step}`, error.code, { cause: error })
}

interface Comment {
  readonly id: string
  readonly passage?: string
  readonly heading?: string
  readonly turn: 'agent' | 'user'
  readonly messages: { readonly by: 'user' | 'agent'; readonly text: string; readonly outcome?: Outcome; readonly options?: string[] }[]
}

function commentOf(thread: Thread): Comment {
  const { id, passage, messages } = thread
  return {
    id,
    ...passage === undefined ? {} : { passage: passage.exact, ...passage.heading === undefined ? {} : { heading: passage.heading } },
    turn: isUnanswered(thread) ? 'agent' : 'user',
    messages: messages.map(({ by, text, outcome, options }) => ({ by, text, ...outcome === undefined ? {} : { outcome }, ...options === undefined ? {} : { options: [...options] } })),
  }
}

const elsewhereText = (name: string): string => `The comments on ${name} may belong to this file. Only the user can say so, in the page of this file: if you expected comments here, tell the user in the conversation.`

function renderComments({ comments, left, elsewhere }: { readonly comments?: readonly Comment[]; readonly left: number; readonly elsewhere?: string }): string {
  const rest = left === 0 ? 'No comment is waiting for your reply' : `${left} ${left === 1 ? 'comment is' : 'comments are'} waiting for your reply`
  if (comments === undefined) return `Replied. ${rest}. ${NO_IDS}`
  return [
    rest,
    ...elsewhere === undefined ? [] : [elsewhereText(elsewhere)],
    ...comments.map(({ id, passage, heading, turn, messages }) => [
      `\nComment ${id}${turn === 'user' ? ' (waiting for the user)' : ''}`,
      ...passage === undefined ? ['On the whole file'] : [`On${heading === undefined ? '' : ` "${heading}"`}: ${passage}`],
      ...messages.map(({ by, text, outcome, options }) => `${by === 'user' ? 'User' : 'Agent'}${outcome === undefined ? '' : ` (${outcome})`}: ${text}${options === undefined ? '' : ` [${options.join(' | ')}]`}`),
    ].join('\n')),
  ].join('\n')
}
