/** The model-facing tools. Between them, agents can do what the notes page offers people, except delete for good. */
import { basename, parse } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { FsError, FsVersion, type FsObservation, type FsTarget } from '@deepseek-ai/dsh-fs'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import { ToolArgsError, defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { NO_IDS, TOOL as FILE_COMMENTS } from '../../../../md-comments/src/shared-with-plugins/both/tool.ts'
import { Refusal, readMarkdown } from '../../../../md-editor/src/shared-with-plugins/host/http.ts'
import type { LastSeen } from './guard.ts'
import type { NoteAgent, NoteLibrary, Saved } from '../disk/library.ts'
import { replies } from '../../both/replies.ts'
import { MAX_IMAGE_BYTES, MINE, NOTES_DIR, OUTCOMES, isNoteName, isUnanswered, notePath, type Deed, type Message, type NoteRow, type OnRecord, type Outcome, type Thread } from '../../both/contract.ts'

const LIST_LIMIT = 100

/** The longest note whose text goes with a refusal, in characters. dsh cuts the middle out of results that are not much longer. */
const MOST_SHOWN = 40_000

const TITLE = { type: 'string', required: true, description: 'Title of the note now; empty when it has no text.' } as const

const TAKEN = ['path', 'folder', 'name', 'file'] as const

/** What each action of `note_manage` takes. */
const ACTIONS = {
  pin: ['path'],
  unpin: ['path'],
  move: ['path', 'folder'],
  trash: ['path'],
  restore: ['path'],
  create_folder: ['name'],
  rename_folder: ['folder', 'name'],
  delete_folder: ['folder'],
  add_picture: ['path', 'file'],
} as const satisfies Record<string, readonly (typeof TAKEN[number])[]>

type Action = keyof typeof ACTIONS

/** What is on record of the actions that put a note elsewhere. */
const PLACED: Partial<Record<Action, Deed>> = { move: 'moved', trash: 'trashed', restore: 'restored' }

/** What each action of `note_comment` needs, and what it takes besides. */
const COMMENT_ACTIONS = {
  list: { needs: ['path'], takes: [] },
  reply: { needs: ['path', 'id', 'outcome', 'text'], takes: ['options'] },
  ask: { needs: ['path', 'text'], takes: ['passage', 'options'] },
} as const satisfies Record<string, { needs: readonly string[]; takes: readonly string[] }>

/** What to do about the refusals a model can recover from. */
const NEXT_STEP: Partial<Record<string, string>> = {
  NOT_A_NOTE: 'Take the path from note_list.',
  IN_TRASH: 'Restore it with note_manage first.',
  NOT_IN_TRASH: 'note_list with in "trash" shows the notes that can be restored.',
  NO_FOLDER: 'note_list returns the folders there are.',
  FOLDER_EXISTS: 'Use that one, or pick another name.',
  BAD_FOLDER_NAME: 'It takes 1 to 80 characters, without a slash, a backslash, a colon, or a dot at the start.',
  FOLDER_HAS_FILES: 'Its notes are in the trash now.',
  NO_COMMENT: 'note_comment list returns the open comments with their ids.',
  RESOLVED: 'Nothing is left to do about it.',
  NO_PASSAGE: 'Copy the passage from the note, or leave it out to ask about the whole note.',
  NOT_YOURS: 'Ask the user in the conversation.',
  TOO_MANY_QUESTIONS: 'Ask the rest in the conversation.',
  UNANSWERED: 'Reply to them with note_comment first.',
}

/** @param changed - tells open pages to read the list again. */
export function registerNoteTools(ctx: Context, lastSeen: LastSeen, library: NoteLibrary, changed: () => void): void {
  /** The comments a Session has listed last, by the path of their note. */
  const listed = new WeakMap<object, Map<string, readonly Thread[]>>()
  /** What refusals have told a Session about notes. It has seen that once its model takes the next step. */
  const told = new WeakMap<object, Map<string, { readonly observation: FsObservation; readonly step: ToolExecution['toolStep'] }>>()
  // What it has seen or done since counts for more.
  ctx.on('fs/observed', (target, _observation, actor) => {
    const session = (actor as Partial<ToolExecution> | undefined)?.agent?.session
    if (session !== undefined) told.get(session)?.delete(target.targetKey)
  })

  /** The root of the calling Session's workspace. Its notes are listed from now on, if it has any. */
  const workspaceOf = async (exec: ToolExecution): Promise<string> => {
    const session = exec.agent?.session
    if (session === undefined) throw new ToolArgsError(['notes need a calling agent with a Session'])
    const scope = await ctx.workspaceFiles.scopeOf(session.id, exec.signal)
    if (scope === undefined) throw new FsError(`no workspace for session "${session.id}"`, 'FS_NOT_FOUND')
    await library.remember(scope.workspaceRoot)
    return scope.workspaceRoot
  }

  /** The calling agent, for a change. The library writes by itself, so a read-only Session has to stop here. */
  const authorOf = (exec: ToolExecution): NoteAgent => {
    const session = exec.agent?.session
    if (session === undefined) throw new ToolArgsError(['notes need a calling agent with a Session'])
    const policy = ctx.sandboxPolicy.resolve({ session })
    if (policy.mode === 'read-only') throw new FsError('this session is read-only, so it cannot change notes', 'FS_SANDBOX_DENIED')
    return { session: session.id, policy }
  }

  /** A note as a call names it. */
  const noted = async (path: string, exec: ToolExecution): Promise<FsTarget> => {
    if (path.trim() === '') throw new ToolArgsError(['path must not be empty'])
    return ctx.fs.resolve(path, { cwd: await workspaceOf(exec), signal: exec.signal })
  }

  /** A note that has a file, and its version there. */
  const existing = async (path: string, exec: ToolExecution): Promise<{ target: FsTarget; path: string; version: FsVersion }> => {
    const target = await noted(path, exec)
    const info = await ctx.fs.stat(target, exec.signal)
    if (info === undefined) throw new FsError(`note "${path}" does not exist. note_list returns the paths of the notes there are.`, 'FS_NOT_FOUND')
    return { target, path: ctx.fs.processPath(target), version: info.version }
  }

  const observe = (target: FsTarget, observation: FsObservation, exec: ToolExecution): void => { ctx.emit('fs/observed', target, observation, exec) }

  /** What a list calls a note. What the call was for is done, so a title that cannot be read is left out. */
  const titled = async (path: string): Promise<{ path: string; title: string }> => ({ path, title: await library.titleOf(path).catch(() => '') })

  /** @param target - the note as the call named it; it may be behind a link. */
  const saved = async (target: FsTarget, { path, version, operation }: Pick<Saved, 'path' | 'version' | 'operation'>, exec: ToolExecution): Promise<{ path: string; title: string; operation: Saved['operation'] }> => {
    observe(target, { kind: 'present', version }, exec)
    changed()
    return { ...await titled(path), operation }
  }

  const seenBy = (target: FsTarget, exec: ToolExecution): FsVersion | undefined => {
    const last = told.get(exec.agent!.session!)?.get(target.targetKey)
    // Calls of one step were all made before any of them was refused. A bridge to another product knows no steps.
    if (last !== undefined && (last.step === undefined || last.step !== exec.toolStep)) observe(target, last.observation, exec)
    return lastSeen(target, exec)
  }

  /**
   * What an agent is told when its change is refused because it has not seen the note's latest text. That text goes
   * with it: a model that comes with file tools of its own reads notes with those, which dsh does not hear of.
   */
  const unseen = async (error: unknown, target: FsTarget | undefined, subject: string, exec: ToolExecution): Promise<unknown> => {
    const refusal = explain(error, subject)
    if (target === undefined || !(refusal instanceof FsError) || refusal.code !== 'FS_NOT_OBSERVED' && refusal.code !== 'FS_STALE_VERSION') return refusal
    // Only the program that made the call gets to know why it was refused, and it can read the note itself.
    if (exec.parent !== undefined) return refusal
    const session = exec.agent!.session!
    const refused = (why: string): HarnessError => new HarnessError(`note "${subject}" ${why}`, refusal.code, { cause: error })
    const tell = (observation: FsObservation, why: string): HarnessError => {
      told.set(session, (told.get(session) ?? new Map<string, never>()).set(target.targetKey, { observation, step: exec.toolStep }))
      return refused(why)
    }
    try {
      const { text, version } = await readMarkdown(ctx.fs, target)
      // Not what a link in the place of a note leads to.
      await library.live(ctx.fs.processPath(target), authorOf(exec))
      const why = `${refusal.code === 'FS_STALE_VERSION' ? 'changed since you last read it, possibly by the user' : 'exists and you had not read it; for a new note, pick another name'}. Nothing was done.`
      if (text.length > MOST_SHOWN) return refused(`${why} It is too long to be shown here. Read it with the read tool first. No other way of reading it counts: without that tool, leave the change to the user.`)
      const last = told.get(session)?.get(target.targetKey)
      if (last?.step !== undefined && last.step === exec.toolStep && last.observation.kind === 'present' && last.observation.version === version) {
        return refused(`${why} The refusal of an earlier call shows all it says now: if you still want this, call again with that in mind.`)
      }
      return tell({ kind: 'present', version: FsVersion(version) }, `${why} Below is all it says now: if you still want this, call again with that in mind.\n\n${text}`)
    } catch (cause: unknown) {
      if ((cause as { code?: unknown }).code !== 'FS_NOT_FOUND') return refusal
      return tell({ kind: 'absent' }, 'is not there any more: it was moved or deleted since you last read it, possibly by the user. Nothing was done. Call again only if it should be there once more.')
    }
  }

  /**
   * The notes of a folder that is to be deleted. Refused when the agent has read one that says something else by now;
   * others it does not claim to know.
   */
  const notesIn = async (folder: string, exec: ToolExecution): Promise<FsTarget[]> => {
    const { notes } = await library.list()
    const targets: FsTarget[] = []
    for (const { path } of notes.filter(row => row.shelf === MINE && row.deletedAt === undefined && `${row.folder}/`.startsWith(`${folder}/`))) {
      const target = await ctx.fs.resolve(path, { signal: exec.signal })
      const seen = seenBy(target, exec)
      if (seen !== undefined && seen !== (await ctx.fs.stat(target, exec.signal))?.version) {
        const refusal = await unseen(new FsError(`"${path}" has text you have not seen`, 'FS_STALE_VERSION'), target, path, exec)
        // It is about this note, not about the folder the call is for.
        throw refusal instanceof FsError ? new HarnessError(refusal.message, refusal.code, { cause: refusal }) : refusal
      }
      targets.push(target)
    }
    return targets
  }

  ctx.tools.register(defineTool({
    name: 'note_list',
    description: 'Find Markdown notes: the user\'s own, and those agents keep in each workspace. Read one with the read tool, and look at its pictures with read_image.',
    host: 'independent',
    isConcurrencySafe: () => true,
    parameters: {
      in: { type: 'string', enum: ['mine', 'agents', 'trash'], description: 'mine: the user\'s own notes. agents: notes kept by agents. trash: deleted notes. Default: all but the trash.' },
      folder: { type: 'string', description: 'Only this folder of the user\'s notes; "" for those in no folder.' },
      query: { type: 'string', description: 'Text the note contains, in any case.' },
      limit: { type: 'integer', description: `Most notes to return. Default ${LIST_LIMIT}.` },
      offset: { type: 'integer', description: 'Notes to skip. Default 0.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          total: { type: 'integer', required: true, description: 'Notes that match, returned or not.' },
          folders: { type: 'array', required: true, items: { type: 'string' }, description: 'All folders of the user\'s notes.' },
          notes: {
            type: 'array',
            required: true,
            description: 'Pinned notes first, then the newest.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                path: { type: 'string', required: true, description: 'Absolute path.' },
                title: { type: 'string', required: true },
                snippet: { type: 'string', required: true, description: 'The start of the text, or the place that matches the query.' },
                folder: { type: 'string', description: 'For the user\'s notes.' },
                workspace: { type: 'string', description: 'Root of the workspace whose agents keep the note.' },
                updated: { type: 'string', required: true },
                pinned: { type: 'boolean', required: true },
                comments: { type: 'integer', description: 'How many comments of the user wait for an answer. note_comment list returns them.' },
                deleted: { type: 'string', description: 'For a note in the trash.' },
              },
            },
          },
        },
      },
      render: (args, value) => [{ type: 'text', text: renderList(value, args.offset ?? 0) }],
      presentationMeta: (_args, { total }) => record({ total }),
    },
    async execute(args, exec) {
      const { limit = LIST_LIMIT, offset = 0, folder } = args
      if (limit < 1 || offset < 0) throw new ToolArgsError(['limit must be at least 1, and offset at least 0'])
      if (folder !== undefined && args.in !== undefined && args.in !== 'mine') throw new ToolArgsError(['folder is one of the user\'s notes, so it goes with in "mine" only'])
      await workspaceOf(exec)
      const { notes, folders } = await library.list(args.query)
      if (folder !== undefined && folder !== '' && !folders.includes(folder)) throw explain(new Refusal(404, 'NO_FOLDER', `no folder "${folder}"`), folder)
      const found = notes.filter(row => folder !== undefined ? row.shelf === MINE && row.folder === folder && row.deletedAt === undefined : isIn(row, args.in))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || dateOf(b) - dateOf(a))
      return {
        total: found.length,
        folders: [...folders],
        notes: found.slice(offset, offset + limit).map(row => ({
          path: row.path,
          title: row.title || basename(row.path, '.md'),
          snippet: row.snippet,
          ...row.shelf === MINE ? { folder: row.folder } : { workspace: row.shelf },
          updated: new Date(row.updatedAt).toISOString(),
          pinned: row.pinned,
          ...row.unanswered === undefined ? {} : { comments: row.unanswered },
          ...row.deletedAt === undefined ? {} : { deleted: new Date(row.deletedAt).toISOString() },
        })),
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'note_write',
    description: 'Create a Markdown note, or replace all of its text. Say where with exactly one of name, folder and path. '
      + 'Your own drafts and working notes go under a name: they are yours to keep and clean up, and the user can read and edit them. '
      + 'Write in the user\'s own notes, with folder or path, only when the user wants that. '
      + 'A note can only be replaced after you read its latest text; to change part of it, use note_edit. '
      + 'The first line is the title. Text can have a color, <span style="color:red">like this</span>, and a highlight, <mark>yellow</mark> or <mark style="background-color:lightgreen">another color</mark>; keep each inside one paragraph. '
      + 'For a picture, write the note first, then take its address from note_manage add_picture.',
    host: 'independent',
    parameters: {
      content: { type: 'string', required: true, description: 'Complete Markdown content.' },
      name: { type: 'string', description: `Your note in this workspace, ${NOTES_DIR}/<name>.md. Letters, digits, ".", "_" and "-" only, such as "deploy-plan".` },
      folder: { type: 'string', description: 'Start a new note in this folder of the user\'s notes; "" for no folder.' },
      path: { type: 'string', description: 'Replace this note, whoever keeps it. A path from note_list or an earlier result, or one the user names: a new note of theirs has no file until somebody writes it.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true, description: 'Absolute path of the note.' },
          title: TITLE,
          operation: { type: 'string', required: true, enum: ['create', 'update'] },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.operation === 'create' ? replies.wrote(value.path) : replies.rewrote(value.path) }],
      presentationMeta: (_args, { path, title, operation }) => record({ path, title, did: operation === 'create' ? 'wrote' : 'rewrote' }),
    },
    async execute({ content, name, folder, path }, exec) {
      if ([name, folder, path].filter(item => item !== undefined).length !== 1) throw new ToolArgsError(['give exactly one of name, folder and path'])
      if (name !== undefined && !isNoteName(name)) {
        throw new ToolArgsError(['name must start with a letter or digit and contain only letters, digits, ".", "_" and "-" (at most 80)'])
      }
      const by = authorOf(exec)
      const root = await workspaceOf(exec)
      let target: FsTarget | undefined
      try {
        if (name !== undefined) {
          target = await ctx.fs.resolve(notePath(name), { cwd: root, signal: exec.signal })
          return await saved(target, await library.writeNamed(root, name, content, seenBy(target, exec), by), exec)
        }
        if (folder !== undefined) {
          const note = await library.create(folder, content, by)
          return await saved(await ctx.fs.resolve(note.path), note, exec)
        }
        target = await noted(path!, exec)
        const real = ctx.fs.processPath(target)
        if (!await library.isFree(real)) await existing(path!, exec)
        return await saved(target, await library.write(real, content, seenBy(target, exec), by), exec)
      } catch (error: unknown) {
        throw await unseen(error, target, name ?? path ?? folder!, exec)
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'note_edit',
    description: 'Replace a passage in a note, the user\'s or an agent\'s. Read the note first, and again when it changed since. Change the user\'s own notes only when the user wants that.',
    host: 'independent',
    parameters: {
      path: { type: 'string', required: true, description: 'A path from note_list or an earlier result.' },
      old_string: { type: 'string', required: true, description: 'Text to replace, exactly as in the note. It must be there once, unless replace_all is true.' },
      new_string: { type: 'string', required: true, description: 'What to put in its place.' },
      replace_all: { type: 'boolean', description: 'Replace every occurrence. Default false.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', required: true, description: 'Absolute path of the note.' },
          title: TITLE,
          count: { type: 'integer', required: true, description: 'In how many places it was replaced.' },
        },
      },
      render: (_args, { path, count }) => [{ type: 'text', text: replies.edited(path, count) }],
      presentationMeta: (_args, { path, title, count }) => record({ path, title, did: 'edited', count }),
    },
    async execute(args, exec) {
      if (args.old_string === '') throw new ToolArgsError(['old_string must not be empty'])
      if (args.old_string === args.new_string) throw new ToolArgsError(['new_string must differ from old_string'])
      const by = authorOf(exec)
      let target: FsTarget | undefined
      try {
        const note = await existing(args.path, exec)
        target = note.target
        const change = { oldString: args.old_string, newString: args.new_string, replaceAll: args.replace_all ?? false }
        const { count = 1, ...edited } = await library.write(note.path, change, seenBy(note.target, exec), by)
        const { path, title } = await saved(note.target, edited, exec)
        return { path, title, count }
      } catch (error: unknown) {
        throw await unseen(error, target, args.path, exec)
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'note_manage',
    description: 'Organize notes and folders. Clean up your own notes when their work is done; organize the user\'s own notes only when the user wants that. '
      + 'What goes to the trash can be restored; only the user can delete for good.',
    host: 'independent',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: Object.keys(ACTIONS) as Action[],
        description: 'pin, unpin (path): keep the note at the top of its list. '
          + 'move (path, folder): into a folder of the user\'s notes; an agent\'s note becomes the user\'s that way. '
          + 'trash (path): read the note first, the user may have added to it, and answer their comments. '
          + 'restore (path): bring a note back from the trash. '
          + 'create_folder (name), rename_folder (folder, name), delete_folder (folder): folders of the user\'s notes; deleting one moves its notes to the trash, unless one of them has changed since you read it, or has comments of the user to answer. '
          + 'add_picture (path, file): keep a PNG, JPEG, GIF or WebP file with the note, and get the address to show it with, ![description](address).',
      },
      path: { type: 'string', description: 'The note: a path from note_list or an earlier result.' },
      folder: { type: 'string', description: 'A folder of the user\'s notes; "" for the top, which only move takes.' },
      name: { type: 'string', description: 'Name for the folder.' },
      file: { type: 'string', description: 'Path of the picture to add.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'Where the note is now, for what is done to a note. For delete_folder, one of those in it.' },
          title: { type: 'string', description: 'Its title.' },
          address: { type: 'string', description: 'Address of the picture in this note, for add_picture.' },
          trashed: { type: 'integer', description: 'How many notes went to the trash, for delete_folder.' },
        },
      },
      render: (args, value) => [{ type: 'text', text: renderChange(args.action, value) }],
      presentationMeta: ({ action, path: from, folder }, { path, title, trashed: count }) => action === 'delete_folder' ? record({ path, title: folder, did: path === undefined ? undefined : 'emptied', count })
        : record({ path, title, did: PLACED[action], from: PLACED[action] === undefined ? undefined : from }),
    },
    async execute({ action, ...given }, exec) {
      const needed: readonly string[] = ACTIONS[action]
      if (TAKEN.some(key => (given[key] !== undefined) !== needed.includes(key))) throw new ToolArgsError([`${action} takes ${needed.join(' and ')}, and nothing else`])
      const { path = '', folder = '', name = '', file = '' } = given
      const by = authorOf(exec)
      try {
        switch (action) {
          case 'create_folder': await library.change({ kind: 'createFolder', name }, by); break
          case 'rename_folder': await library.change({ kind: 'renameFolder', folder, name }, by); break
          case 'delete_folder': {
            const targets = await notesIn(folder, exec)
            const deleted = await library.change({ kind: 'deleteFolder', folder }, by)
            for (const target of targets) observe(target, { kind: 'absent' }, exec)
            return deleted
          }
          default: {
            const note = await existing(path, exec)
            if (action === 'pin' || action === 'unpin') {
              await library.change({ kind: 'pin', path: note.path, pinned: action === 'pin' }, by)
              return await titled(note.path)
            }
            if (action === 'add_picture') return { ...await titled(note.path), ...await library.addImage(note.path, await readPicture(file, exec), by) }
            if (action === 'trash') {
              await library.live(note.path, by)
              const seen = seenBy(note.target, exec)
              if (seen !== note.version) throw await unseen(new FsError(`"${path}" has text you have not seen`, seen === undefined ? 'FS_NOT_OBSERVED' : 'FS_STALE_VERSION'), note.target, path, exec)
            }
            const { path: now = note.path } = await library.change(action === 'move' ? { kind: 'move', path: note.path, folder } : { kind: action, path: note.path }, by)
            // The next note at that path is another note.
            if (now !== note.path) observe(note.target, { kind: 'absent' }, exec)
            return await titled(now)
          }
        }
        return {}
      } catch (error: unknown) {
        throw explain(error, path || folder || name)
      } finally {
        changed()
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'note_comment',
    description: 'Read and answer the user\'s comments on a note, or leave a question beside a note of yours. '
      + `When the user sends you comments, deal with each one, changing the note where it asks for that, and then reply to every one by its id; there is no need to repeat the replies in the conversation. ${NO_IDS} `
      + 'Only the user closes comments. Do not write answers or questions into the text of the note.',
    host: 'independent',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: Object.keys(COMMENT_ACTIONS) as (keyof typeof COMMENT_ACTIONS)[],
        description: 'list (path): the open comments. '
          + 'reply (path, id, outcome, text, options): answer one of them. '
          + 'ask (path, text, passage, options): leave a question the user can answer later, only about notes agents keep, and only when you cannot decide it yourself.',
      },
      path: { type: 'string', required: true, description: 'The note: a path from the comments, from note_list or from an earlier result.' },
      id: { type: 'string', description: 'The comment, by the id it came with.' },
      outcome: { type: 'string', enum: [...OUTCOMES], description: 'changed: the note now does what the comment asks. declined: it stays as it is, and text says why. question: the user has to decide first.' },
      text: { type: 'string', description: 'One or two sentences, in the language of the comment. For changed, what you changed.' },
      options: { type: 'array', items: { type: 'string' }, description: 'For a question: 2 to 4 short answers the user can pick from.' },
      passage: { type: 'string', description: 'What the question is about, exactly as in the note.' },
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
                passage: { type: 'string', description: 'The text it is about, without Markdown; not there for a comment on the whole note.' },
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
          path: { type: 'string', required: true, description: 'Absolute path of the note.' },
          title: TITLE,
          id: { type: 'string', description: 'For ask: the id of the question.' },
          left: { type: 'integer', description: 'How many comments of this note still wait for an answer of yours.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderComments(value) }],
      presentationMeta: ({ action, outcome }, { path, title }) => record({ path, title, did: action === 'ask' ? 'asked' : action === 'reply' ? outcome : undefined }),
    },
    async execute({ action, path, ...given }, exec) {
      const { needs, takes }: { needs: readonly string[]; takes: readonly string[] } = COMMENT_ACTIONS[action]
      const names = Object.entries(given).flatMap(([name, value]) => value === undefined ? [] : [name])
      if (needs.some(name => name !== 'path' && !names.includes(name)) || names.some(name => !needs.includes(name) && !takes.includes(name))) {
        throw new ToolArgsError([`${action} takes ${needs.join(', ')}${takes.length === 0 ? '' : `, and if needed ${takes.join(', ')}`}`])
      }
      const { id = '', outcome, text = '', options = [], passage } = given
      try {
        if (action === 'list') {
          const note = await existing(path, exec)
          const open = (await library.margin(note.path)).threads.filter(({ resolved }) => resolved !== true)
          const session = exec.agent!.session!
          listed.set(session, (listed.get(session) ?? new Map<string, readonly Thread[]>()).set(note.path, open))
          // Asked for in the conversation, they get here without having been sent.
          if (open.some(isUnanswered)) await library.takeUp(note.path, session.id)
          return { ...await titled(note.path), comments: open.map(commentOf), left: open.filter(isUnanswered).length }
        }
        const by = authorOf(exec)
        const note = await existing(path, exec)
        if (action === 'reply') {
          const seen: readonly Message[] | undefined = listed.get(exec.agent!.session!)?.get(note.path)?.find(thread => thread.id === id)?.messages
          return { ...await titled(note.path), left: await library.answer(note.path, id, { text, outcome: outcome!, options }, seen ?? [], by) }
        }
        return { ...await titled(note.path), id: await library.ask(note.path, { text, options }, passage, by) }
      } catch (error: unknown) {
        // Comments on any other Markdown file are for the tool of the comments plugin, if there is one. It leaves alone what would be a note in another workspace.
        if (error instanceof Refusal && error.code === 'NOT_A_NOTE' && !couldBeNote(path) && ctx.tools.get(FILE_COMMENTS) !== undefined) {
          throw new HarnessError(`${error.message}. The comments on it are read and answered with ${FILE_COMMENTS}.`, error.code, { cause: error })
        }
        throw explain(error, path)
      } finally {
        if (action !== 'list') changed()
      }
    },
  }))

  const readPicture = async (file: string, exec: ToolExecution): Promise<Buffer> => {
    const target = await ctx.fs.resolve(file, { cwd: await workspaceOf(exec), signal: exec.signal })
    try {
      return Buffer.from(await ctx.fs.readBytes(target, exec.signal, MAX_IMAGE_BYTES))
    } catch (error: unknown) {
      if (!(error instanceof FsError) || error.code !== 'FS_TOO_LARGE') throw error
      throw new HarnessError(`"${file}" is too large: a picture can have at most ${MAX_IMAGE_BYTES} bytes`, 'IMAGE_TOO_LARGE', { cause: error })
    }
  }
}

/** Whether a path has the place and the name of a note in some workspace, which need not be one that is known. */
const couldBeNote = (path: string): boolean => /(?:^|\/)\.dsh\/notes\/(?:\.trash\/)?[^/]+\.md$/.test(path.replaceAll('\\', '/')) && isNoteName(parse(path).name)

/** What conversations show of a call, which is kept with its result. Leaves out what is not known. */
function record(facts: { readonly [Key in keyof OnRecord]: OnRecord[Key] | undefined }): Record<string, string | number> {
  return Object.fromEntries(Object.entries(facts).filter((fact): fact is [string, string | number] => fact[1] !== undefined && fact[1] !== ''))
}

/** Whether a row is on the list an agent asks for. */
function isIn(row: NoteRow, list: 'mine' | 'agents' | 'trash' | undefined): boolean {
  if (row.deletedAt !== undefined || list === 'trash') return row.deletedAt !== undefined && list === 'trash'
  return list === undefined || (row.shelf === MINE) === (list === 'mine')
}

/** The date a list goes by: when a note was deleted, or last changed. */
const dateOf = (row: NoteRow): number => row.deletedAt ?? row.updatedAt

/** Tell the model what to do about the refusals it can recover from. dsh reports the code of its own errors only. */
function explain(error: unknown, subject: string): unknown {
  if (error instanceof Refusal) {
    return new HarnessError([`${error.message}.`, NEXT_STEP[error.code]].filter(Boolean).join(' '), error.code, { cause: error })
  }
  if (!(error instanceof FsError)) return error
  switch (error.code) {
    case 'FS_NOT_OBSERVED':
      return new FsError(`note "${subject}" exists and you have not read it. Read it first; for a new note, pick another name.`, error.code, { cause: error })
    case 'FS_STALE_VERSION':
      return new FsError(`note "${subject}" changed since you last read it, possibly by the user. Read it again before changing it.`, error.code, { cause: error })
    case 'FS_SANDBOX_DENIED':
      return new FsError(`note "${subject}" cannot be written: this session's sandbox does not allow writing there.`, error.code, { cause: error })
    default:
      return error
  }
}

interface Listed {
  readonly total: number
  readonly folders: readonly string[]
  readonly notes: readonly {
    readonly path: string; readonly title: string; readonly snippet: string; readonly folder?: string; readonly workspace?: string
    readonly updated: string; readonly pinned: boolean; readonly comments?: number; readonly deleted?: string
  }[]
}

function renderList({ total, folders, notes }: Listed, offset: number): string {
  const range = notes.length === total ? '' : `, ${notes.length === 0 ? 'none' : `${offset + 1} to ${offset + notes.length}`} shown`
  return [
    `${total} ${total === 1 ? 'note' : 'notes'}${range}`,
    ...folders.length === 0 ? [] : [`Folders of the user's notes: ${folders.join(', ')}`],
    ...notes.map(note => [
      `\n${note.title}`,
      note.path,
      [
        note.pinned ? 'pinned' : '',
        note.deleted === undefined ? `updated ${note.updated}` : `deleted ${note.deleted}`,
        note.comments === undefined ? '' : `${note.comments} ${note.comments === 1 ? 'comment' : 'comments'} to answer`,
      ].filter(Boolean).join(', '),
      ...note.snippet === '' ? [] : [note.snippet],
    ].join('\n')),
  ].join('\n')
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

function renderComments({ comments, id, left }: { readonly comments?: readonly Comment[]; readonly id?: string; readonly left?: number }): string {
  if (id !== undefined) return replies.asked(id)
  const rest = left === 0 ? 'No comment is waiting for your reply' : `${left} ${left === 1 ? 'comment is' : 'comments are'} waiting for your reply`
  if (comments === undefined) return replies.answered(`${rest}. ${NO_IDS}`)
  return [rest, ...comments.map(({ id, passage, heading, turn, messages }) => [
    `\nComment ${id}${turn === 'user' ? ' (waiting for the user)' : ''}`,
    ...passage === undefined ? ['On the whole note'] : [`On${heading === undefined ? '' : ` "${heading}"`}: ${passage}`],
    ...messages.map(({ by, text, outcome, options }) => `${by === 'user' ? 'User' : 'Agent'}${outcome === undefined ? '' : ` (${outcome})`}: ${text}${options === undefined ? '' : ` [${options.join(' | ')}]`}`),
  ].join('\n'))].join('\n')
}

function renderChange(action: Action, { path = '', address, trashed }: { path?: string; address?: string; trashed?: number }): string {
  switch (action) {
    case 'pin': return 'Pinned the note'
    case 'unpin': return 'Unpinned the note'
    case 'move': return replies.moved(path)
    case 'trash': return replies.trashed(path)
    case 'restore': return replies.restored(path)
    case 'create_folder': return 'Created the folder'
    case 'rename_folder': return 'Renamed the folder'
    case 'delete_folder': return `Deleted the folder and moved ${trashed} ${trashed === 1 ? 'note' : 'notes'} from it to the trash`
    case 'add_picture': return `Added the picture. To show it: ![description](${address})`
  }
}
