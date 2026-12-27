/** Copy of the notes page. The rest of what it says is the editor's own copy. */
import type { EditorKey } from 'dsh-plugin-md-editor/client'
import { enComments, zhComments } from '../../../md-comments/src/shared-with-plugins/client/words.ts'
import { enTalk, zhTalk } from './talk-locales.ts'

export const zh = {
  ...zhComments,
  'panel': '笔记',

  'view.mine': '我的笔记',
  'view.agents': 'Agent 的笔记',
  'view.agentsHint': 'Agent 写的笔记会按工作区出现在这里，由 Agent 自己维护。',
  'view.trash': '最近删除',
  'view.defaultWorkspace': '默认工作区',

  'folder.new': '新建文件夹',
  'folder.name': '文件夹名称',
  'folder.rename': '重命名',
  'folder.delete': '删除文件夹',
  'folder.more': '文件夹操作',
  'folder.show': '展开文件夹',
  'folder.hide': '收起文件夹',
  'folder.confirm': '删除文件夹“{name}”？',
  'folder.confirmText': '里面的 {count} 篇笔记会移到“最近删除”。',

  'list.new': '新建笔记',
  'list.results': '搜索结果',
  'list.hide': '隐藏列表',
  'list.show': '显示列表',
  'list.search': '搜索所有笔记',
  'list.searchTrash': '搜索已删除的笔记',
  'list.empty': '没有笔记',
  'list.noResults': '没有找到“{query}”',
  'list.failed': '笔记列表读取失败：{error}',
  'list.untitled': '新建笔记',
  'list.noText': '没有其他文字',
  'list.back': '返回列表',

  'date.pinned': '置顶',
  'date.today': '今天',
  'date.yesterday': '昨天',
  'date.week': '过去 7 天',
  'date.month': '过去 30 天',

  'note.more': '笔记操作',
  'note.pin': '置顶',
  'note.unpin': '取消置顶',
  'note.move': '移动到',
  'note.keep': '移到我的笔记',
  'note.delete': '删除',
  'note.restore': '恢复',
  'note.purge': '永久删除',
  'note.none': '选择一篇笔记，或新建一篇',
  'note.readOnly': '已删除的笔记不能编辑，恢复后可以继续写。',
  'note.openPage': '在“笔记”中打开',
  'note.source': '来自对话：',

  'side.label': '批注和改动',
  'side.open': '打开批注和改动',
  'side.close': '收起',
  'side.comments': '批注',
  'side.changes': '改动',
  'side.ask': '问 Agent',

  'comment.none': '还没有批注。选中一段文字，或者直接批注整篇。',
  'comment.whole': '批注整篇笔记',
  'comment.onWhole': '整篇笔记',

  'change.none': '没有照批注做的改动要看。',
  'change.count': '改了 {count} 处',
  'change.revertAll': '全部退回',
  'change.accept': '知道了',
  'change.format': '只改了格式',
  'change.notation': 'Agent 只调整了写法，内容没有变',

  'list.waiting': '有 {count} 条等你看',
  'list.changed': 'Agent 改过，你还没看',

  'trash.empty': '全部永久删除',
  'trash.confirm': '永久删除“{name}”？',
  'trash.confirmAll': '永久删除 {count} 篇笔记？',
  'trash.confirmText': '删除后无法恢复。',

  'done.trashed': '已移到“最近删除”',
  'done.kept': '已移到“我的笔记”',
  'done.undo': '撤销',
  'dialog.close': '关闭',

  'error.NOT_LATEST': 'Agent 刚刚又改了这篇笔记，请再看一眼。',
  'error.ALREADY_SENT': '这条已经发出去了，可以再补一条回复。',
  'error.NO_COMMENT': '这条批注已经不在了。',
  'error.COMMENT_TOO_LONG': '一条批注不能超过 10000 字。',
  'error.FOLDER_EXISTS': '已经有同名的文件夹了。',
  'error.BAD_FOLDER_NAME': '文件夹名称不能为空、不能以点开头，也不能含有斜杠或冒号。',
  'error.NOT_AN_IMAGE': '只能放 PNG、JPEG、GIF 和 WebP 图片。',
  'error.IMAGE_TOO_LARGE': '图片不能超过 20 MB。',
  'error.FOLDER_HAS_FILES': '文件夹里还有不是笔记的文件，所以保留了文件夹。其中的笔记已移到“最近删除”。',

  // What the editor says of a file, said of a note.
  'file.missing': '这份笔记不存在或已被删除。',
  'error.FS_TOO_LARGE': '一篇笔记不能超过 1 MB。',
  'error.FS_NOT_TEXT': '这份笔记不是 UTF-8 文本。',
  'error.conflict': '这份笔记有未解决的冲突，请先选择保留哪一版。',
  'save.conflict': '这份笔记在磁盘上被改过了，和你正在编辑的内容不一致。',
  'editor.label': '笔记正文',
  'editor.hint': '输入 / 插入标题、清单、图片等',

  ...zhTalk,
}

export type NoteKey = EditorKey | keyof typeof zh
export type Translate = (key: NoteKey, params?: Record<string, string | number>) => string

export const en: Record<keyof typeof zh, string> = {
  ...enComments,
  'panel': 'Notes',

  'view.mine': 'My notes',
  'view.agents': 'Agents\' notes',
  'view.agentsHint': 'Notes agents write appear here by workspace. Agents keep them up to date themselves.',
  'view.trash': 'Recently deleted',
  'view.defaultWorkspace': 'Default workspace',

  'folder.new': 'New folder',
  'folder.name': 'Folder name',
  'folder.rename': 'Rename',
  'folder.delete': 'Delete folder',
  'folder.more': 'Folder actions',
  'folder.show': 'Show folders',
  'folder.hide': 'Hide folders',
  'folder.confirm': 'Delete folder "{name}"?',
  'folder.confirmText': 'Its notes ({count}) move to Recently deleted.',

  'list.new': 'New note',
  'list.results': 'Search results',
  'list.hide': 'Hide the list',
  'list.show': 'Show the list',
  'list.search': 'Search all notes',
  'list.searchTrash': 'Search deleted notes',
  'list.empty': 'No notes',
  'list.noResults': 'Nothing found for "{query}"',
  'list.failed': 'Could not read the notes: {error}',
  'list.untitled': 'New note',
  'list.noText': 'No additional text',
  'list.back': 'Back to the list',

  'date.pinned': 'Pinned',
  'date.today': 'Today',
  'date.yesterday': 'Yesterday',
  'date.week': 'Previous 7 days',
  'date.month': 'Previous 30 days',

  'note.more': 'Note actions',
  'note.pin': 'Pin',
  'note.unpin': 'Unpin',
  'note.move': 'Move to',
  'note.keep': 'Move to my notes',
  'note.delete': 'Delete',
  'note.restore': 'Restore',
  'note.purge': 'Delete permanently',
  'note.none': 'Select a note, or start a new one',
  'note.readOnly': 'Deleted notes cannot be edited. Restore it to keep writing.',
  'note.openPage': 'Open in Notes',
  'note.source': 'From the conversation ',

  'side.label': 'Comments and changes',
  'side.open': 'Show comments and changes',
  'side.close': 'Close',
  'side.comments': 'Comments',
  'side.changes': 'Changes',
  'side.ask': 'Ask agent',

  'comment.none': 'No comments yet. Select some text, or comment on the whole note.',
  'comment.whole': 'Comment on the whole note',
  'comment.onWhole': 'The whole note',

  'change.none': 'No changes made for comments are left to look at.',
  'change.count': 'Changes: {count}',
  'change.revertAll': 'Revert all',
  'change.accept': 'Got it',
  'change.format': 'Formatting only',
  'change.notation': 'Written differently, with the same content',

  'list.waiting': '{count} waiting for you',
  'list.changed': 'Changed by an agent since you last looked',

  'trash.empty': 'Delete all permanently',
  'trash.confirm': 'Delete "{name}" permanently?',
  'trash.confirmAll': 'Delete {count} notes permanently?',
  'trash.confirmText': 'This cannot be undone.',

  'done.trashed': 'Moved to Recently deleted',
  'done.kept': 'Moved to My notes',
  'done.undo': 'Undo',
  'dialog.close': 'Close',

  'error.NOT_LATEST': 'An agent has just changed this note again. Have another look.',
  'error.ALREADY_SENT': 'This has been sent already. You can add a reply.',
  'error.NO_COMMENT': 'This comment is gone.',
  'error.COMMENT_TOO_LONG': 'A comment can have at most 10,000 characters.',
  'error.FOLDER_EXISTS': 'A folder with this name already exists.',
  'error.BAD_FOLDER_NAME': 'A folder name cannot be empty, start with a dot, or contain slashes or colons.',
  'error.NOT_AN_IMAGE': 'Only PNG, JPEG, GIF and WebP pictures can be added.',
  'error.IMAGE_TOO_LARGE': 'A picture can have at most 20 MB.',
  'error.FOLDER_HAS_FILES': 'The folder also holds files that are not notes, so it was kept. Its notes moved to Recently deleted.',

  // What the editor says of a file, said of a note.
  'file.missing': 'This note does not exist or was deleted.',
  'error.FS_TOO_LARGE': 'A note can have at most 1 MB.',
  'error.FS_NOT_TEXT': 'This note is not UTF-8 text.',
  'error.conflict': 'This note has an unresolved conflict. Choose which version to keep first.',
  'save.conflict': 'This note changed on disk and no longer matches what you are editing.',
  'editor.label': 'Note text',
  'editor.hint': 'Type / for headings, lists, pictures and more',

  ...enTalk,
}
