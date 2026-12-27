/** Copy of the comments themselves, and the words around them in a message. Plugins that show comments start from it and say it their way where it is about something else than a file. */

import { COMMENT_WORD } from '../both/message.ts'

/** What the cards say. */
export const zhComments = {
  'comment.add': '批注',
  'comment.placeholder': '写下你的意见',
  'comment.none': '还没有批注。选中一段文字，或者直接批注全文。',
  'comment.noText': '还没有内容。写几句，就可以批注了。',
  'comment.whole': '批注全文',
  'comment.onWhole': '全文',
  'comment.lost': '原文已经改掉，找不到位置',
  'comment.showResolved': '已解决 {count} 条',
  'comment.hideResolved': '收起已解决的',
  'comment.resolve': '解决',
  'comment.reopen': '重新打开',
  'comment.edit': '修改',
  'comment.delete': '删除',
  'comment.save': '保存',
  'comment.unfinished': '上一条批注还没写完，先写完它或取消。',
  'comment.reply': '回复',
  'comment.replyMore': '回复…',
  'comment.replyPlaceholder': '写下你的回复',
  'comment.unsent': '还没发送',
  'comment.waiting': '已发送，等 Agent 答复',
  'comment.ignored': 'Agent 没有答复',
  'comment.again': '待重新发送',

  'outcome.changed': '已改',
  'outcome.declined': '没改',
  'outcome.question': '要你定',
  'outcome.reverted': '已退回',

  'change.revert': '退回',

  'dialog.cancel': '取消',
}

export type CommentKey = keyof typeof zhComments
/** A page's `t` as far as the cards need it. */
export type CommentTranslate = (key: CommentKey, params?: Record<string, string | number>) => string

export const enComments: Record<CommentKey, string> = {
  'comment.add': 'Comment',
  'comment.placeholder': 'Say what you think',
  'comment.none': 'No comments yet. Select some text, or comment on the whole file.',
  'comment.noText': 'There is nothing here yet. Write something to comment on it.',
  'comment.whole': 'Comment on the whole file',
  'comment.onWhole': 'The whole file',
  'comment.lost': 'The text these were on is gone',
  'comment.showResolved': 'Resolved ({count})',
  'comment.hideResolved': 'Hide resolved',
  'comment.resolve': 'Resolve',
  'comment.reopen': 'Reopen',
  'comment.edit': 'Edit',
  'comment.delete': 'Delete',
  'comment.save': 'Save',
  'comment.unfinished': 'You are still writing a comment. Finish or cancel that one first.',
  'comment.reply': 'Reply',
  'comment.replyMore': 'Reply…',
  'comment.replyPlaceholder': 'Write a reply',
  'comment.unsent': 'Not sent yet',
  'comment.waiting': 'Sent, waiting for the agent',
  'comment.ignored': 'Not answered',
  'comment.again': 'To be sent again',

  'outcome.changed': 'Changed',
  'outcome.declined': 'Not changed',
  'outcome.question': 'Your call',
  'outcome.reverted': 'Reverted',

  'change.revert': 'Revert',

  'dialog.cancel': 'Cancel',
}

/** What an agent reads around the comments. The page takes it off again when it shows the message, also from old ones: these words stay as they are. */
export const zhMessage = {
  'send.comment': COMMENT_WORD.zh,
  'send.whole': '全文',
  'send.original': '批注时这里写的是：{text}',
  'send.user': '我：{text}',
  'send.agent': 'Agent：{text}',
  'send.options': '（可选：{options}）',
}

export type MessageKey = keyof typeof zhMessage
export type MessageTranslate = (key: MessageKey, params?: Record<string, string | number>) => string

export const enMessage: Record<MessageKey, string> = {
  'send.comment': COMMENT_WORD.en,
  'send.whole': 'Whole file',
  'send.original': 'When I commented, this read: {text}',
  'send.user': 'Me: {text}',
  'send.agent': 'Agent: {text}',
  'send.options': ' (options: {options})',
}
