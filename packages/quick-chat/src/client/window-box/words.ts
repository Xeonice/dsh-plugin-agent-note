/** Copy of the box over the whole window. What agents read is in here too, and is said in the language of the page. */
export const zhWindow = {
  'window.open': '问 Agent',
  'window.with': '已带上 {count} 样',
  'window.news': '有新的回答',
  'window.and': '，',
  'window.ask': '问这段',
  'window.invite': '问点什么…',
  'window.front': '带上正开着的 {name}',
  'window.comments': '批注 {count} 条',
  'window.pieces': '选中 {count} 处',
  'window.without': '这次不带这条',
  'window.commentsStay': '批注没有搬过来，还在 {name} 旁边。点批注栏底下的“发送”，就发到这个会话。',
  'window.name': '关于 {name}',
  'window.nameComments': '按批注改 {name}',

  'window.line': '第 {from} 行',
  'window.lines': '第 {from}–{to} 行',
  'window.aboutLine': '约第 {from} 行',
  'window.aboutLines': '约第 {from}–{to} 行',
  'window.page': '第 {from} 页',
  'window.pages': '第 {from}–{to} 页',
  'window.ofConversation': '会话「{title}」里的一段',
  'window.ofTerminal': '终端「{title}」里的一段',
}

export type WindowKey = keyof typeof zhWindow

export const enWindow: Record<WindowKey, string> = {
  'window.open': 'Ask the agent',
  'window.with': 'With it: {count}',
  'window.news': 'There is a new answer',
  'window.and': ', ',
  'window.ask': 'Ask about this',
  'window.invite': 'Ask anything…',
  'window.front': 'Add what is open: {name}',
  'window.comments': 'Comments: {count}',
  'window.pieces': 'Selected: {count}',
  'window.without': 'Leave it out this time',
  'window.commentsStay': 'The comments are still beside {name}. Send them from there, and they go to this conversation.',
  'window.name': 'About {name}',
  'window.nameComments': 'Comments: {name}',

  'window.line': 'line {from}',
  'window.lines': 'lines {from}–{to}',
  'window.aboutLine': 'around line {from}',
  'window.aboutLines': 'around lines {from}–{to}',
  'window.page': 'page {from}',
  'window.pages': 'pages {from}–{to}',
  'window.ofConversation': 'from the conversation "{title}"',
  'window.ofTerminal': 'from the terminal "{title}"',
}
