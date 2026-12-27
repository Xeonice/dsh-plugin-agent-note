/** Copy of what sending a message says, whatever it is about. */

export const zhSending = {
  'send.failed': '操作没有完成：{error}',
  'send.going': '发送中…',
  'send.error.missing': '这个会话已经不在了，请换一个。',
  'send.error.archived': '这个会话已归档。请先恢复它，或换一个。',
  'send.error.closed': '这个会话现在打不开，请稍后再试，或换一个。',
  'send.error.noWorkspace': '还没有工作区，请先在会话页添加一个。',
  'send.error.blind': '这个会话用的模型看不了图片。请去掉图片，或换一个会话。',
  'send.error.pictures': '图片没有发出去：太多、太大，或者格式不对。请去掉几张再试。',
  'send.error.files': '这个 dsh 收不了从电脑加的文件。请去掉它们，或先放进工作区再用 @ 选。',
  'open.error.missing': '这个会话已经不在了。',
  'open.error.archived': '这个会话已归档，恢复后才能打开。',
}

export type SendingKey = keyof typeof zhSending
/** A page's `t` as far as sending needs it. */
export type SendingTranslate = (key: SendingKey, params?: Record<string, string | number>) => string

export const enSending: Record<SendingKey, string> = {
  'send.failed': 'That did not work: {error}',
  'send.going': 'Sending…',
  'send.error.missing': 'This conversation no longer exists. Choose another one.',
  'send.error.archived': 'This conversation is archived. Restore it first, or choose another one.',
  'send.error.closed': 'This conversation cannot be opened right now. Try again later, or choose another one.',
  'send.error.noWorkspace': 'There is no workspace yet. Add one where you start conversations.',
  'send.error.blind': 'The model of this conversation cannot look at pictures. Remove them, or choose another conversation.',
  'send.error.pictures': 'The pictures were not accepted: too many, too large, or in another format. Remove some and try again.',
  'send.error.files': 'This dsh takes no files from the computer. Remove them, or put them into the workspace and name them with @.',
  'open.error.missing': 'This conversation no longer exists.',
  'open.error.archived': 'This conversation is archived. Restore it to open it.',
}
