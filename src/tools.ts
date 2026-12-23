/** The model-facing tools: `note_write` drafts a note, `note_review` hands it to the user and waits, `note_delete` cleans up. */
import { dirname, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, type FsTarget, type FsVersion } from '@deepseek-ai/dsh-fs'
import type { SandboxExecutionPolicy } from '@deepseek-ai/dsh-sandbox'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import { ToolArgsError, defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { UserQuestionError, type AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import type { LastSeen } from './guard.ts'
import { numbered, type NoteLibrary } from './library.ts'
import { CONFIRM_LABEL, IMAGES_DIR, NOTES_DIR, REVISE_LABEL, TRASH_DIR, isNoteName, notePath, reviewId } from './shared.ts'

type Decision = 'confirmed' | 'changes_requested' | 'dismissed'

const NAME_PARAMETER = {
  type: 'string',
  required: true,
  description: 'Note name without extension, such as "deploy-plan". Letters, digits, ".", "_" and "-" only.',
} as const

/** Resolve the note a call names inside its own Session's workspace. */
async function locate(ctx: Context, name: string, exec: ToolExecution): Promise<{ target: FsTarget; workspaceRoot: string }> {
  if (!isNoteName(name)) {
    throw new ToolArgsError(['name must start with a letter or digit and contain only letters, digits, ".", "_" and "-" (at most 80)'])
  }
  const session = exec.agent?.session
  if (session === undefined) throw new ToolArgsError(['notes need a calling agent with a Session'])
  const scope = await ctx.workspaceFiles.scopeOf(session.id, exec.signal)
  if (scope === undefined) throw new FsError(`no workspace for session "${session.id}"`, 'FS_NOT_FOUND')
  const { workspaceRoot } = scope
  return { target: await ctx.fs.resolve(notePath(name), { cwd: workspaceRoot, signal: exec.signal }), workspaceRoot }
}

/** The calling Session's own limits. */
function policyOf(ctx: Context, exec: ToolExecution): SandboxExecutionPolicy {
  return ctx.sandboxPolicy.resolve(exec.agent === undefined ? {} : { session: exec.agent.session })
}

/** Read a note and record that this Session has now seen that exact version. */
async function observe(ctx: Context, target: FsTarget, exec: ToolExecution): Promise<{ text: string; version: FsVersion }> {
  const version = await versionOf(ctx, target, exec)
  const text = await ctx.fs.readText(target, exec.signal)
  ctx.emit('fs/observed', target, { kind: 'present', version }, exec)
  return { text, version }
}

async function versionOf(ctx: Context, target: FsTarget, exec: ToolExecution): Promise<FsVersion> {
  const info = await ctx.fs.stat(target, exec.signal)
  if (info === undefined) throw new FsError(`note "${target.displayPath}" does not exist; create it with note_write first`, 'FS_NOT_FOUND')
  return info.version
}

/** Tell the model what to do about the refusals it can recover from. */
function explain(error: unknown, path: string): unknown {
  if (!(error instanceof FsError)) return error
  switch (error.code) {
    case 'FS_NOT_OBSERVED':
      return new FsError(`note "${path}" exists and you have not read it. Read it first, or pick another name.`, error.code, { cause: error })
    case 'FS_STALE_VERSION':
      return new FsError(`note "${path}" changed since you last read it, possibly by the user. Read it again before changing it.`, error.code, { cause: error })
    case 'FS_SANDBOX_DENIED':
      return new FsError(`note "${path}" cannot be written: this session's sandbox does not allow workspace writes.`, error.code, { cause: error })
    default:
      return error
  }
}

export function registerNoteTools(ctx: Context, lastSeen: LastSeen, library: NoteLibrary): void {
  ctx.tools.register(defineTool({
    name: 'note_write',
    description: `Create or fully replace a Markdown note at ${NOTES_DIR}/<name>.md. These notes are yours to keep and clean up; the user can read and edit them. `
      + 'Use it for drafts and working notes; it does not wait for the user. '
      + 'Change part of an existing note with the edit tool on the returned path. Call note_review when you need the user to confirm a note. '
      + `To show a picture, save it as PNG, JPEG, GIF or WebP in ${NOTES_DIR}/${IMAGES_DIR}/ (create the folder if needed) under a name without spaces, and write ![description](${IMAGES_DIR}/file.png). `
      + 'Text can have a color, <span style="color:red">like this</span>, and a highlight, <mark>yellow</mark> or <mark style="background-color:lightgreen">another color</mark>; keep each inside one paragraph. '
      + `Earlier notes: glob "${NOTES_DIR}/*.md"; to search their text, grep with path "${NOTES_DIR}".`,
    parameters: {
      name: NAME_PARAMETER,
      content: { type: 'string', required: true, description: 'Complete Markdown content.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true, description: 'Absolute path of the note.' },
          operation: { type: 'string', required: true, enum: ['create', 'update'] },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `${value.operation === 'create' ? 'Created' : 'Updated'} note ${value.path}` }],
    },
    async execute(args, exec) {
      const { target, workspaceRoot } = await locate(ctx, args.name, exec)
      try {
        const intent = await ctx.waterfall('fs/write-intent', target, exec, () => undefined)
        const outcome = await ctx.fs.writeText(target, args.content, intent, exec.signal, policyOf(ctx, exec))
        // The note is written; failing to list its workspace later is no reason to report otherwise.
        await library.remember(workspaceRoot).catch((error: unknown) => { ctx.logger.warn('agent-note: %s', error) })
        ctx.emit('fs/observed', target, { kind: 'present', version: outcome.version }, exec)
        return { path: ctx.fs.processPath(target), operation: outcome.operation }
      } catch (error: unknown) {
        throw explain(error, target.displayPath)
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'note_review',
    description: 'Open an existing note for the user and wait until they confirm it or ask for changes. '
      + 'The user may edit the note first, so continue from the returned content, not from what you wrote. '
      + 'Only decision "confirmed" is approval.',
    parameters: {
      name: NAME_PARAMETER,
      question: { type: 'string', required: true, description: 'One sentence telling the user what to check or decide, in their language.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          decision: { type: 'string', required: true, enum: ['confirmed', 'changes_requested', 'dismissed'] },
          path: { type: 'string', required: true, description: 'Absolute path of the note.' },
          changed: { type: 'boolean', required: true, description: 'Whether the note differs from the version you last saw.' },
          content: { type: 'string', description: 'Complete note content after the review. Absent when the user moved or deleted the note.' },
          feedback: { type: 'string', description: 'What the user wrote beside their decision.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderReview(value) }],
    },
    async execute(args, exec) {
      const question = args.question.trim()
      if (question === '') throw new ToolArgsError(['question must not be empty'])
      const { target } = await locate(ctx, args.name, exec)
      const path = ctx.fs.processPath(target)
      await versionOf(ctx, target, exec)
      // Not the version found now: the user may already have edited the note before this call.
      const known = lastSeen(target, exec)
      const id = reviewId(args.name)
      let answer: AskUserQuestionAnswer | undefined
      try {
        answer = await ctx.userQuestions.ask({
          questions: [{
            id,
            header: 'Note review',
            question,
            detail: path,
            options: [
              { label: CONFIRM_LABEL, description: 'Continue with the note as it is now.' },
              { label: REVISE_LABEL, description: 'Send the note back to the agent.' },
            ],
          }],
          ...exec.agent === undefined ? {} : { agent: exec.agent },
          signal: exec.signal,
        })
      } catch (error: unknown) {
        // Dismissing takes the turn back; any other failure is not an answer and stays a failure.
        if (!(error instanceof UserQuestionError) || error.code !== 'ASK_CANCELLED') throw error
        exec.concludeTurn()
      }
      // The user can move or delete the note meanwhile. What they answered counts all the same.
      const after = await observe(ctx, target, exec).catch((error: unknown) => {
        if (!(error instanceof FsError) || error.code !== 'FS_NOT_FOUND') throw error
        ctx.emit('fs/observed', target, { kind: 'absent' }, exec)
        return undefined
      })
      const reply = answer?.answers.find(item => item.id === id)
      const feedback = reply?.custom?.trim() ?? ''
      const decision: Decision = reply === undefined ? 'dismissed'
        : reply.selected.includes(CONFIRM_LABEL) ? 'confirmed' : 'changes_requested'
      return {
        decision,
        path,
        changed: after?.version !== known,
        ...after === undefined ? {} : { content: after.text },
        ...feedback === '' ? {} : { feedback },
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'note_delete',
    description: 'Delete a note you no longer need, such as a draft whose work is done. Read it first: the user may have added to it. The user can still restore it.',
    parameters: { name: NAME_PARAMETER },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { path: { type: 'string', required: true, description: 'Path the note had.' } },
      },
      render: (_args, value) => [{ type: 'text', text: `Deleted note ${value.path}` }],
    },
    async execute(args, exec) {
      const { target } = await locate(ctx, args.name, exec)
      await versionOf(ctx, target, exec)
      try {
        const expected = await ctx.waterfall('fs/delete-intent', target, exec, () => undefined)
        const outcome = await ctx.fs.moveFile(target, await freeInTrash(ctx, target, args.name, exec), {
          ...expected === undefined ? {} : { expectedSource: expected },
          expectedDestination: { kind: 'createIfAbsent' },
        }, exec.signal, policyOf(ctx, exec))
        if (!outcome.sourceDeleted) throw new FsError(outcome.sourceFailure.message, outcome.sourceFailure.code)
      } catch (error: unknown) {
        throw explain(error, target.displayPath)
      }
      ctx.emit('fs/observed', target, { kind: 'absent' }, exec)
      const path = ctx.fs.processPath(target)
      // The next note of this name is another note.
      await library.change({ kind: 'pin', path, pinned: false }).catch((error: unknown) => { ctx.logger.warn('agent-note: %s', error) })
      return { path }
    },
  }))
}

/** Where a deleted note goes: a name in the trash that no earlier deletion took. */
async function freeInTrash(ctx: Context, note: FsTarget, name: string, exec: ToolExecution): Promise<FsTarget> {
  const cwd = join(dirname(ctx.fs.processPath(note)), TRASH_DIR)
  for (let count = 1; ; count += 1) {
    const target = await ctx.fs.resolve(`${count === 1 ? name : numbered(name, count)}.md`, { cwd, signal: exec.signal })
    if (await ctx.fs.stat(target, exec.signal) === undefined) return target
  }
}

const HEADLINE: Record<Decision, (path: string) => string> = {
  confirmed: path => `The user confirmed the note ${path}.`,
  changes_requested: path => `The user asked for changes to the note ${path}. This is not approval.`,
  dismissed: path => `The user closed the review of ${path} without deciding. This is not approval.`,
}

/** Repeat the note only when the model has not seen this version of it. */
function renderReview(value: { decision: Decision; path: string; changed: boolean; content?: string; feedback?: string }): string {
  return [
    HEADLINE[value.decision](value.path),
    value.feedback === undefined ? '' : `User feedback: ${value.feedback}`,
    value.content === undefined ? 'The user moved or deleted the note during the review, so there is nothing left to edit at this path. Do not create it again unless they ask.'
      : value.changed ? `The note changed since you last saw it. Its content is now:\n\n${value.content}` : 'The note is unchanged since you last saw it.',
  ].filter(Boolean).join('\n')
}
