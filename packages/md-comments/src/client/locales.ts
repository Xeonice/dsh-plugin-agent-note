/** Copy of the page. The rest of what it says is the editor's own copy. */
import type { EditorKey } from 'dsh-plugin-md-editor/client'
import { enComments, enMessage, zhComments, zhMessage } from '../shared-with-plugins/client/words.ts'

export const zh = {
  ...zhComments,
  ...zhMessage,
  'editor.old': '这个版本的批注插件要配同一版本的 Markdown 编辑器（dsh-plugin-md-editor），现在装着的是旧版。请把编辑器，或者带着它的那个插件，一起更新，然后重启 dsh。',

  'side.label': '批注',
  'side.open': '打开批注',
  'side.close': '收起批注',
  'side.toDecide': '{label}，{count} 条要你定',
  'side.unresolved': '{label}，{count} 条没有解决',
  'side.failed': '没能读到批注：{error}',
  'side.newer': '这些批注是更新的版本写下的，在这里只能看。更新插件后可以继续批注。',

  'foot.toDecide': '{count} 条要你定',
  'foot.toRead': '{count} 条看过就可以解决',
  'foot.both': '{questions} 条要你定，另 {count} 条看过就可以解决',

  'stray.gone': '{name} 不在了。',
  'stray.replaced': '{name} 现在是另一个文件。',
  'stray.ask': '它的 {count} 条批注看起来属于这个文件，要挂过来吗？',
  'stray.attach': '挂过来',
  'stray.refuse': '不是',

  'send.beside': '发到左边的会话',
  'send.go': '发送 {count} 条',
  'send.going': '发送中…',
  'send.anyway': '仍发到左边',
  'send.ignored': '有 {count} 条 Agent 没有答复',
  'send.again': '重新带上',
  'send.noTool': '这个会话是 PTC 模式，Antigravity 的模型在里面用不了批注工具：批注不会有答复。',
  'send.error.missing': '这个会话已经不在了，请在别的会话里打开这个文件再发。',
  'send.error.archived': '这个会话已归档。请先恢复它，或在别的会话里打开这个文件再发。',
  'send.error.closed': '这个会话现在打不开，请稍后再试。',
  'send.error.unsaved': '文件没有存上，所以没有发送：{error}',
  'send.error.unnoted': '消息已经发出去了，只是没能记下发过哪些批注，它们还会显示成没发送。再点一次发送会补记，不会重复发。',
  'send.error.nothing': '没有要发的批注了，所以没有发送。',
  // Tells an agent what to do with the comments. The page knows its messages by this, old ones too: it stays as it is.
  'send.closing': '（共 {count} 条批注。请逐条处理，每条都用 md_comment 按编号答复：改好了用 changed，不改用 declined 并说明理由，需要我来定用 question。）',

  'chat.commentsOn': '{name} 的 {count} 条批注',

  'call.someFile': '文件',
  'call.list.running': '正在看 {name} 的批注',
  'call.list.done': '看了 {name} 的批注',
  'call.list.failed': '没能看到 {name} 的批注',
  'call.list.left': '{count} 条等答复',
  'call.reply.running': '正在答复 {name} 的批注',
  'call.reply.done': '答复了 {name} 的批注',
  'call.reply.failed': '没能答复 {name} 的批注',
  'call.reply.changed': '已修改',
  'call.reply.declined': '没有改',
  'call.reply.question': '需要你来定',

  'error.ALREADY_SENT': '这条已经发出去了，可以再补一条回复。',
  'error.NO_COMMENT': '这条批注已经不在了。',
  'error.COMMENT_TOO_LONG': '一条批注不能超过 10000 字。',
  'error.NO_STRAY': '那些批注已经不在原来的地方了。',
  'error.NEWER_FORM': '这些批注是更新的版本写下的，更新插件后才能改。',
  'error.FS_NOT_FOUND': '这个文件已经不在了。',
  'error.FS_PERMISSION_DENIED': '没有权限写这个文件夹，批注存不下来。',
}

type CommentsKey = keyof typeof zh
export type PageKey = EditorKey | CommentsKey
export type Translate = (key: PageKey, params?: Record<string, string | number>) => string

export const en: Record<CommentsKey, string> = {
  ...enComments,
  ...enMessage,
  'editor.old': 'This version of the comments needs the Markdown editor (dsh-plugin-md-editor) of the same version, and the one here is older. Update the editor, or the plugin that brings it, and restart dsh.',

  'side.label': 'Comments',
  'side.open': 'Show comments',
  'side.close': 'Close comments',
  'side.toDecide': '{label}, for you to decide: {count}',
  'side.unresolved': '{label}, unresolved: {count}',
  'side.failed': 'Could not read the comments: {error}',
  'side.newer': 'A newer version has written these comments, so they can only be read here. Update the plugin to go on with them.',

  'foot.toDecide': 'For you to decide: {count}',
  'foot.toRead': 'To read and resolve: {count}',
  'foot.both': 'For you to decide: {questions}, to read and resolve: {count}',

  'stray.gone': '{name} is gone.',
  'stray.replaced': '{name} is another file now.',
  // Behind one of the two above.
  'stray.ask': ' Its comments ({count}) look like they belong to this file. Bring them here?',
  'stray.attach': 'Bring them here',
  'stray.refuse': 'No',

  'send.beside': 'To the conversation on the left',
  'send.go': 'Send {count}',
  'send.going': 'Sending…',
  'send.anyway': 'Send to the left anyway',
  'send.ignored': 'Left without an answer: {count}',
  'send.again': 'Include again',
  'send.noTool': 'This conversation runs in PTC mode, where Antigravity models have no tool for comments: they stay without an answer.',
  'send.error.missing': 'This conversation no longer exists. Open the file in another one to send the comments.',
  'send.error.archived': 'This conversation is archived. Restore it first, or open the file in another one.',
  'send.error.closed': 'This conversation cannot be opened right now. Try again later.',
  'send.error.unsaved': 'Nothing was sent, as the file could not be saved: {error}',
  'send.error.unnoted': 'The message was sent. Which comments went with it could not be recorded, so they still show as not sent. Send again to record it; the agent does not get them twice.',
  'send.error.nothing': 'Nothing was sent, as there are no comments left to send.',
  'send.closing': '(Comments: {count}. Work through them one by one, and answer each by its id with md_comment: changed once you have made the change, declined with your reason if you do not make it, question if I have to decide.)',

  'chat.commentsOn': 'Comments on {name}: {count}',

  'call.someFile': 'a file',
  'call.list.running': 'Reading the comments on {name}',
  'call.list.done': 'Read the comments on {name}',
  'call.list.failed': 'Could not read the comments on {name}',
  'call.list.left': 'To answer: {count}',
  'call.reply.running': 'Answering a comment on {name}',
  'call.reply.done': 'Answered a comment on {name}',
  'call.reply.failed': 'Could not answer a comment on {name}',
  'call.reply.changed': 'Changed',
  'call.reply.declined': 'Not changed',
  'call.reply.question': 'You decide',

  'error.ALREADY_SENT': 'This has been sent already. You can add a reply.',
  'error.NO_COMMENT': 'This comment is gone.',
  'error.COMMENT_TOO_LONG': 'A comment can have at most 10,000 characters.',
  'error.NO_STRAY': 'Those comments are no longer where they were.',
  'error.NEWER_FORM': 'A newer version has written these comments. Update the plugin to change them.',
  'error.FS_NOT_FOUND': 'This file is gone.',
  'error.FS_PERMISSION_DENIED': 'Comments cannot be kept here, as this folder cannot be written to.',
}
