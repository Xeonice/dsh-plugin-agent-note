# DeepSeek Harness 的 Markdown 和快速对话插件

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）用的四个插件，Web 版和桌面版都能装：

| 插件 | 作用 | 文件夹 |
| --- | --- | --- |
| [`dsh-plugin-md-editor`](packages/md-editor/README.md) | 编辑器：工作区里的 `.md` 文件点开就能改，自动保存 | `packages/md-editor` |
| [`dsh-plugin-md-comments`](packages/md-comments/README.md) | 批注：给任意 `.md` 写批注，发给 agent，每一条都有答复 | `packages/md-comments` |
| [`dsh-plugin-quick-chat`](packages/quick-chat/README.md) | 快速对话：打开的文件底下、窗口右下角的小对话框，看着文件、选段、终端或回答时随手问 agent | `packages/quick-chat` |
| [`dsh-plugin-agent-note`](packages/agent-note/README.md) | 笔记：把上面三个一起装上的集成插件，再加上笔记页和给 agent 的笔记工具 | `packages/agent-note` |

```
笔记 ─┬─ 编辑器      可以单独装
      ├─ 快速对话    可以单独装
      └─ 批注        可以单独装，会带上编辑器
```

- **编辑器和快速对话是底层**，互不相干，各自单独装就能用。
- **批注建立在编辑器之上**，给普通 `.md` 写批注，装它会带上编辑器。
- **笔记是集成插件**，不单独存在：装它就是把四个一起装上。正文用的是编辑器，对话框用的是快速对话，停用其中一个，笔记也跟着停。批注可以单独停用，少的只是普通 `.md` 上的批注，笔记自己的批注不靠它。

怎么安装、更新和卸载，见各插件的说明。

## 代码怎么放

`packages/` 下一个文件夹是一个插件。根目录本身不发布，只放四个插件共用的东西：配置、构建脚本 `scripts/build.mjs`、检查下面这些规则的 `scripts/packages.test.ts`。每个插件里面都一样分：

```
packages/<插件>/
  src/
    host.ts                 跑在 dsh 里的那一半，从这里开始
    client.ts               跑在网页里的那一半，从这里开始
    host/                   只在 dsh 里跑
    client/                 只在网页里跑
    both/                   两边都用
    shared-with-plugins/    别的插件也会用的，里面同样分 host、client、both
  test-setup/               测试的公用搭建
  locale/  icon.svg  cordis.patch.yml    dsh 装插件时读的
```

用不着的文件夹就没有。

- **一个文件夹是屏幕上的一处，或者一件事。** 直接放在 `host/`、`client/` 下面的，要么几个文件夹都用，要么把它们接起来，比如页面接口 `route.ts`、样式和文字。
- **`shared-with-plugins/` 以外都是自己的。** 这个文件夹里的代码，构建时会复制进每个用到它的插件，所以改了它，用到它的插件也要重新构建、一起发布；笔记和快速对话用了批注的代码，停用批注插件却不影响它们，也是因为这个。
- **正在运行的东西不复制，有两种拿法。** 离不开的，写进自己的 `inject`，按名字引用：批注离不开编辑器，笔记离不开编辑器和快速对话，用的是它们的 `client.ts` 导出的那些（有哪些会话这类跟着 dsh 变的，从 `ctx.quickChat` 拿），其中一个停用，自己也停。可有可无的，用到时才从 `ctx` 里等：快速对话等 `ctx.mdComments`，等不到就不显示那一部分，引用那个插件时只能用 `import type`。`md-editor-`、`quick-chat-` 开头的样式名别的插件也在用，改名会影响它们。
- **测试就在它测的文件旁边。** `x.test.ts` 测 `x`，内容多的再分一份，叫 `x.某方面.test.ts`。旁边没有测试的，要么由用到它的文件顺带测到，要么没有测。改了共享的代码，请在根目录跑全部测试。

下面几条由 `scripts/packages.test.ts` 检查，违反了测试会失败：插件只按编辑器、批注、快速对话、笔记这个顺序引用前面的，而且只引用共享的（测试除外）；谁离不开谁，只在测试开头的 `BUILT_ON` 写一处，安装时带上谁、页面从哪里拿、启动时等谁都要和它一致，离得开也一起装的（笔记带上批注）写在 `ALSO_BRINGS`；可有可无的插件只引用类型，不会把它整个打包进来；dsh 和网页两半不互相引用；每个测试旁边都有它测的文件；对话框和发送不认识笔记、批注和编辑器，发消息只有一条路；四个插件同一个版本。

### 编辑器 `packages/md-editor/src`

| 文件夹 | 内容 |
| --- | --- |
| `client/open-file/` | 一个打开的文件：标签页、自动保存、冲突 |
| `client/editor/` | 正文本身：显示、撤销、图片、链接 |
| `client/menus/` | 工具栏、`/` 菜单、颜色面板 |
| `client/code-blocks/` | 代码块的按键、语言和颜色 |
| `client/markdown/` | Markdown 的读入和写回 |
| `client/comments-and-changes/` | 画在正文里的批注和别人的改动，选中文字时的按钮 |
| `shared-with-plugins/` | 接口的公共部分、找文件、按文字找回一段话 |

其余的见[编辑器的“代码”](packages/md-editor/README.md#代码)。

### 批注 `packages/md-comments/src`

| 文件夹 | 内容 |
| --- | --- |
| `host/disk/` | 文件旁边的批注文件，文件改名、挪走后把批注找回来 |
| `host/agent-tools/` | 给 agent 的 `md_comment`，管住 dsh 自带的文件工具 |
| `client/beside-file/` | 文件旁边的气泡按钮、批注栏、“这是不是原来那个文件” |
| `client/sending/` | 把批注发给 agent |
| `client/in-conversations/` | dsh 的会话里怎么显示 |
| `shared-with-plugins/` | 一条批注是什么、能怎么改，批注列表和卡片，消息里怎么写；笔记上的批注用的也是这些 |

其余的见[批注的“代码”](packages/md-comments/README.md#代码)。

### 快速对话 `packages/quick-chat/src`

| 文件夹 | 内容 |
| --- | --- |
| `client/chat-box/` | 对话框：位置和拖动，重新排版的 dsh 输入框，带上的东西，里面的对话。它不知道自己开在什么上面，只认共享的 `subject.ts` 和 `setting.ts` 里说的那几样 |
| `client/sending/` | 把一条消息发到会话：有哪些会话、发到哪个、怎么发。不管消息里写的是什么，所有发送都走这里 |
| `client/window-box/` | 整个窗口的圆钮和对话框：什么时候自己出来、“问这段”、攒下的附件和批注、写成什么样的消息 |
| `client/looking-at/` | 正开着什么文件，选中了哪一段、在第几行第几页，把它标出来、滚到看得见的地方。每种查看器一个文件，在 `viewers/` |
| `shared-with-plugins/` | 开在什么上面、放在哪、一条消息里有什么；笔记给对话框的就是这些 |

其余的见[快速对话的“代码”](packages/quick-chat/README.md#代码)。

### 笔记 `packages/agent-note/src`

| 文件夹 | 内容 |
| --- | --- |
| `host/disk/` | 笔记库和图片；笔记旁边的隐藏文件，记着批注和照批注改动之前的正文（代码里叫 `margin`） |
| `host/agent-tools/` | 给 agent 的五个工具，管住 dsh 自带的文件工具 |
| `client/notes-page/` | 笔记页：文件夹和列表 |
| `client/sidebar-tab/` | 会话右侧的笔记标签页 |
| `client/open-note/` | 一篇打开的笔记和它的右栏，上面两处共用；标签页里批注下面的发送栏 |
| `client/note-to-agent/` | 把一篇笔记交给对话框和发送：带上哪些批注和选段、写成什么样、发出去以后记下什么 |
| `client/in-conversations/` | dsh 的会话里怎么显示笔记 |

其余的见[笔记的“代码”](packages/agent-note/README.md#代码)。

### 想改什么，去哪儿找

| 想改 | 插件 | 文件 |
| --- | --- | --- |
| 自动保存，“文件被别人改了” | 编辑器 | [`client/open-file/document.ts`](packages/md-editor/src/client/open-file/document.ts) |
| 一种格式在 Markdown 里怎么写 | 编辑器 | [`client/markdown/schema.ts`](packages/md-editor/src/client/markdown/schema.ts) |
| 没动过的地方保持原来的写法 | 编辑器 | [`client/markdown/markdown.ts`](packages/md-editor/src/client/markdown/markdown.ts)、[`lines.ts`](packages/md-editor/src/client/markdown/lines.ts) |
| `/` 菜单里有什么 | 编辑器 | [`client/menus/blocks.ts`](packages/md-editor/src/client/menus/blocks.ts) |
| agent 改动的红绿标记 | 编辑器 | [`client/comments-and-changes/changes.ts`](packages/md-editor/src/client/comments-and-changes/changes.ts)，颜色在 [`client/style.css`](packages/md-editor/src/client/style.css) |
| 批注跟着它那段文字走 | 编辑器 | [`client/comments-and-changes/comments.ts`](packages/md-editor/src/client/comments-and-changes/comments.ts)、[`shared-with-plugins/both/passages.ts`](packages/md-editor/src/shared-with-plugins/both/passages.ts) |
| 批注的卡片 | 批注 | [`shared-with-plugins/client/CommentList.tsx`](packages/md-comments/src/shared-with-plugins/client/CommentList.tsx)、[`cards.css`](packages/md-comments/src/shared-with-plugins/client/cards.css) |
| 文件改名后批注还在 | 批注 | [`host/disk/follow.ts`](packages/md-comments/src/host/disk/follow.ts) |
| 文件的批注发给 agent 时怎么写 | 批注 | [`client/sending/file-message.ts`](packages/md-comments/src/client/sending/file-message.ts) |
| 笔记的批注和话发给 agent 时怎么写 | 笔记 | [`client/note-to-agent/message.ts`](packages/agent-note/src/client/note-to-agent/message.ts) |
| 默认发到哪个会话 | 快速对话 | [`client/sending/conversations.ts`](packages/quick-chat/src/client/sending/conversations.ts) 的 `targetFor`；和一篇笔记有关的是哪几个，在笔记的 [`client/note-to-agent/subject.ts`](packages/agent-note/src/client/note-to-agent/subject.ts) |
| agent 的工具，为什么被拒绝 | 批注、笔记 | [`批注 tools.ts`](packages/md-comments/src/host/agent-tools/tools.ts)、[`批注 guard.ts`](packages/md-comments/src/host/agent-tools/guard.ts)；[`笔记 tools.ts`](packages/agent-note/src/host/agent-tools/tools.ts)、[`笔记 guard.ts`](packages/agent-note/src/host/agent-tools/guard.ts) |
| 哪些改动算批注带来的 | 笔记 | [`host/agent-tools/follow-turns.ts`](packages/agent-note/src/host/agent-tools/follow-turns.ts)、[`host/disk/rounds.ts`](packages/agent-note/src/host/disk/rounds.ts) |
| 笔记的移动、删除、图片 | 笔记 | [`host/disk/library.ts`](packages/agent-note/src/host/disk/library.ts) |
| 页面和 dsh 之间的接口 | 各插件 | 编辑器 [`host.ts`](packages/md-editor/src/host.ts)，批注 [`host/route.ts`](packages/md-comments/src/host/route.ts)，笔记 [`host/route.ts`](packages/agent-note/src/host/route.ts) |
| 笔记列表的数据和搜索 | 笔记 | [`client/library.ts`](packages/agent-note/src/client/library.ts) |
| agent 挪走笔记时，页面怎么跟过去 | 笔记 | [`client/moves.ts`](packages/agent-note/src/client/moves.ts) |
| 对话框里 dsh 的输入框怎么排 | 快速对话 | [`client/chat-box/chat.css`](packages/quick-chat/src/client/chat-box/chat.css)、[`FieldFrame.tsx`](packages/quick-chat/src/client/chat-box/FieldFrame.tsx) |
| 带上的东西怎么收成一排 | 快速对话 | [`client/chat-box/tags/`](packages/quick-chat/src/client/chat-box/tags) |
| 对话框什么时候自己出来 | 快速对话 | [`client/window-box/by-itself.ts`](packages/quick-chat/src/client/window-box/by-itself.ts) |
| 对话框的位置和拖动 | 快速对话 | [`shared-with-plugins/client/place.ts`](packages/quick-chat/src/shared-with-plugins/client/place.ts)、[`client/chat-box/Movable.tsx`](packages/quick-chat/src/client/chat-box/Movable.tsx) |
| 让对话框开在别的东西上，要给它什么 | 快速对话 | 问的是什么 [`shared-with-plugins/client/subject.ts`](packages/quick-chat/src/shared-with-plugins/client/subject.ts)，开在哪、怎么收 [`setting.ts`](packages/quick-chat/src/shared-with-plugins/client/setting.ts)；整个窗口的是怎么给的，见 [`client/window-box/subject.ts`](packages/quick-chat/src/client/window-box/subject.ts)，笔记的见 [`client/note-to-agent/subject.ts`](packages/agent-note/src/client/note-to-agent/subject.ts) |
| 别的插件能让对话框做什么 | 快速对话 | [`client/face.tsx`](packages/quick-chat/src/client/face.tsx) |
| 文件和选中的几段发给 agent 时怎么写 | 快速对话 | [`client/window-box/message.ts`](packages/quick-chat/src/client/window-box/message.ts)；会话里怎么认出来，见 [`sent-pieces.ts`](packages/quick-chat/src/client/window-box/sent-pieces.ts) |
| 在一种查看器里认出选中的是第几行、第几页 | 快速对话 | [`client/looking-at/viewers/`](packages/quick-chat/src/client/looking-at/viewers) |
| 回答里的文件名换成标题 | 笔记 | [`client/in-conversations/titles.ts`](packages/agent-note/src/client/in-conversations/titles.ts) |
| 会话里的笔记工具卡片 | 笔记 | [`client/in-conversations/ToolCards.tsx`](packages/agent-note/src/client/in-conversations/ToolCards.tsx) |
| 页面上的文字 | 各插件 | `client/locales.ts`；对话框自己的在 [`client/chat-box/words.ts`](packages/quick-chat/src/client/chat-box/words.ts)，窗口上那个的在 [`client/window-box/words.ts`](packages/quick-chat/src/client/window-box/words.ts)，发送失败的在 [`client/sending/words.ts`](packages/quick-chat/src/client/sending/words.ts)，会话里和笔记有关的在 [`client/talk-locales.ts`](packages/agent-note/src/client/talk-locales.ts)，批注卡片的在 [`shared-with-plugins/client/words.ts`](packages/md-comments/src/shared-with-plugins/client/words.ts) |

## 开发

需要 Node.js 22 以上和 pnpm。

```sh
pnpm install          # 顺带构建四个插件的 lib/
pnpm typecheck
pnpm test
pnpm build            # 改完要重启 dsh
```

只构建或只测一个插件，在它的文件夹里运行 `pnpm build`、`pnpm test`。改了 `shared-with-plugins/` 里的，或者准备发布，请在根目录全部构建、全部测一遍。

## 许可

[MIT](LICENSE)
