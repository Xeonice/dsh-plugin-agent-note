# dsh-plugin-agent-note

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）用的 Markdown 笔记插件，Web 版和桌面版都能装。左边栏多一个“笔记”页，里面分两类：

- **我的笔记**：你自己的笔记库，有文件夹、置顶、搜索和最近删除。你让 agent 帮忙时，它也能在这里写和整理。
- **Agent 的笔记**：agent 自己写、自己清理的草稿，按工作区分开。你可以看、可以改；想长期留下的，移到“我的笔记”。

页面左边只有一栏：上面是文件夹、Agent 的笔记和最近删除，下面是选中那一项里的笔记。点标题可以收起上面的文件夹，下次打开还是你上次的样子；要专心写时，整栏也能收起来，只留正文。

## 它是一个集成插件

笔记由三部分合成：正文用编辑器写，和 agent 说话用快速对话，它自己管笔记的存放、笔记页和给 agent 的工具。给普通 `.md` 写批注的插件也跟着一起来。装笔记，就是把下面四个一起装上，不用再单独装另外三个：

| 插件 | 作用 |
| --- | --- |
| [`dsh-plugin-md-editor`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md) | 编辑器。工作区里的 `.md` 文件点开就能改，自动保存；不管新建、移动和删除，也没有给 agent 的工具 |
| [`dsh-plugin-md-comments`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-comments/README.md) | 包含编辑器，再加上给工作区里任意 `.md` 写批注、发给 agent、收它的答复 |
| [`dsh-plugin-quick-chat`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/quick-chat/README.md) | 快速对话。窗口右下角的圆钮，看着文件、选段、终端或回答时随手问 agent；笔记上的对话框用的也是它 |
| `dsh-plugin-agent-note` | 上面三个和笔记，一起装上。笔记的批注是它自己的，不靠批注插件 |

不要笔记、只想要其中一个的话，单独装那一个就行。和笔记都装了，也只会加载一次（更新时请一起更新）。插件页的“包含的组件”里能看到它们：

- 停用编辑器或快速对话，笔记也会一起停用，再打开就回来，笔记文件和写了一半的话都在。停用期间插件页会提示“本页面的插件未能完成同步”，那是笔记在等它们，点重试没有用。
- 停用批注，笔记和笔记的批注照常，普通 `.md` 的批注整个停下：文件上的按钮和批注栏、给 agent 的 `md_comment` 都没有了，圆钮的对话框也不带它们，以前发过的批注在会话里显示成原文。写下的批注留在文件旁边，再打开还在。
- 其中哪个也单独装了的话，那里的开关点不了，请用各自插件顶部的开关。只关单独装的那个不会停，因为笔记也带着它；只想停用批注的，先卸掉单独装的那个，这里的开关就能点了。

怎么写、怎么存成 Markdown，见[编辑器的说明](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md#编辑)。

笔记里多一样：可以添加图片。有四种放法：工具栏的图片按钮、`/图片`、粘贴截图、把文件拖进正文。支持 PNG、JPEG、GIF 和 WebP，单张不超过 20 MB。

## 和 agent 一起改

笔记上一直浮着一个对话框，平时只有一行：写一句话，按回车就发给 agent，这篇笔记和它的标题会自动带上。它默认在正文下方，挡住字了就拖开：抓住它的上沿或空白处拖，换一篇笔记、下次打开都还在那儿，双击上沿放回原处。

- **带上什么**：选中文字点“问 Agent”，这段话会变成输入框上的一个标签，跟着下一句一起发；还没发的批注也是。图片可以用加号选、粘贴，或者拖进来。不想带的，点标签上的叉。
- **发给谁**：发送键左边可以选新会话，或已有的某个会话。发过一次，笔记就记住它，下次接着聊。没发过的，默认开新会话；哪个会话的 agent 在笔记旁留了问题，就默认回给它。你自己选了别的，就以你选的为准。从笔记开的新会话都用标准模式，不管你平时默认用哪个：PTC 模式里有些模型用不上笔记工具，标准模式没有这个限制（通过别的插件接进来的模型，还要先在那个插件里打开工具桥，见“给 agent 的工具”）。
- **看结果**：发出去后，对话框展开成整段对话，agent 边做边显示，发送键变成停止键。不想看就点右上角收起（光标在输入框里时按 Esc 也行），只留一行进度，做完后这一行换成它的回答，点一下再展开。收起时它要问你什么、要你授权，这一行会提醒你，展开就能答；还没答就写了别的，会先留在框里，等你答完再发。它交了计划等你批，点这一行就到会话页看全文。选模型、看用量这些，点展开后右上角的箭头，到会话页里做。
- **说标题，不说文件名**：你的笔记按新建时间命名，agent 光看路径不知道该怎么称呼它，所以消息里会告诉它标题，请它在回答里写标题（这段说明不显示在会话里，但复制你发过的消息时会带出来）。收起时的那一行里，它写了文件名的，也会换成标题。

笔记右上角的气泡按钮打开右栏。里面有“批注”，agent 改过这篇之后还会多一个“改动”：

- **批注**：选中一段文字点“批注”，或者批注整篇。攒几条，再从对话框一起发给 agent。agent 改完逐条答复：已改、没改（附原因）、要你定（附选项，点一下就选好了，跟着下一条消息发出去）。agent 停下了却没有答复的，卡片上会写明，点对话框上的“重新带上”可以再发一次。批注只有你能关掉，正文里不会多出任何标记。
- **改动**：agent 改了哪里，正文里直接标出来，新加的绿色、删掉的红色划线。可以退回其中一处，也可以全部退回；看完点“知道了”，标记就收掉。你自己后来写的字不受影响。

另外还有几处：

- agent 写自己的笔记时，拿不准的可以在旁边留个问题给你，列表里会显示有几条等你看。
- 会话里 agent 动过笔记的话，回答下面会列出是哪几篇、做了什么（改了几处、答复了几条，挪走或删掉也算），点一下就打开。
- 回答下面还有“存成笔记”，存下的笔记顶上有回到那次会话的链接。
- 点回答里的笔记链接，会在会话右侧的标签页里打开，两类笔记都能直接改；后来挪了位置的也找得到，在“最近删除”里的可以当场恢复。要看列表、搜别的笔记，点标签页右上角的箭头到笔记页。
- 标签页里没有笔记的这个对话框：批注直接发到左边这个会话，“问 Agent”的话进那边的输入框。

agent 自己的笔记，要等你打开过，之后的改动才会标出来；你从没看过的，没有“改了哪里”可言。

能标出来的，是 agent 用笔记工具和 dsh 自带的 `write`、`edit`、`apply_patch` 做的改动。它用 `bash` 或者模型自带的文件工具改的，和你用别的编辑器改的一样，都当成你自己写的，不会标，也不能在这里退回。

## 看别的东西时也能问

不在笔记页的时候，窗口右下角有一个圆钮，点开也是一个对话框。看着代码、PDF、表格或终端，想问一句，不用离开，也不会打断左边的会话。它就是一起装上的[快速对话插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/quick-chat/README.md)，怎么用见它的说明。它的位置和笔记上的对话框各记各的。

## 安装

需要 dsh 0.3（0.3.0 的预览版也行，0.4 还不行）和 pnpm，Node.js 按 dsh 要求的版本就行。

```sh
dsh plugin --profile web add dsh-plugin-agent-note
dsh --profile web
```

装完最后如果提示 `peer dependencies have issues`，可以忽略：那几个包由 dsh 自己提供。

更新时换成 `dsh-plugin-agent-note@latest` 再运行一次，然后重启 dsh。单独装过编辑器、快速对话或批注插件的，请一起更新到同一个版本，不然 `.md` 里选中文字时可能没有“问这段”。更新以后笔记自己带着它们，单独装的也可以卸掉，写过的批注都在。新版发布不到一天时，pnpm 可能还给旧版，把 `latest` 换成版本号（如 `@0.4.0`）就行。每一版改了什么，见 [Releases](https://github.com/Xeonice/dsh-plugin-agent-note/releases)。

桌面版在客户端的“插件 → 添加插件”里填 `dsh-plugin-agent-note` 安装。更新时在插件页点开它，按“更新到…”，不用重启。编辑器、快速对话或批注插件也单独装着的，先把它们和笔记都停用，逐个更新完再都打开：有一个还开着，dsh 就会拒绝更新，还会把正在更新的那个关掉。npm 装的 `dsh` 管不了桌面版；想用命令的话，在客户端菜单的“管理 dsh 命令…”里装上它自带的那个，退出客户端后再运行，profile 是 `desktop`。

或者从源码装，在仓库里：

```sh
pnpm install          # 顺带构建 lib/
dsh plugin --profile web add "$PWD/packages/agent-note"
```

以前从仓库根目录装过的（`add "$PWD"`），先运行 `dsh plugin --profile web remove dsh-plugin-agent-note`，再像上面这样装：插件现在在 `packages/agent-note` 里，根目录装不了。

从源码换回 npm 上的版本时，卸载以后先看一眼 `<dsh 主目录>/profiles/<profile>/node_modules/`：里面要是还留着指向仓库的 `dsh-plugin-…` 链接，删掉再装。不然安装会顺着链接清空仓库里那几个包的 `node_modules`（源码不动，重新 `pnpm install` 就好）。反过来，从 npm 上的版本换成源码后，要重启 dsh。

卸载：`dsh plugin --profile web remove dsh-plugin-agent-note`。笔记文件会留下。

## 文件在哪

| 内容 | 位置 |
| --- | --- |
| 我的笔记 | `<dsh 主目录>/data/dsh-plugin-agent-note/notes/`，文件夹就是目录 |
| Agent 的笔记 | `<工作区>/.dsh/notes/<名字>.md`；不想提交进 git 的话，请自行忽略这个目录 |
| 图片 | 上面两处各自的 `.assets/`，正文里写的是相对地址。永久删除笔记时，它正文里的图如果没有别处用到，会一起删掉；先前就从正文里拿掉的图，文件会留下 |
| 批注、agent 改动之前的正文 | 笔记旁边的隐藏文件 `.<笔记文件名>.json`，跟着笔记一起移动和删除（从项目里挪进来的文件，批注在 `.<文件名>.comments` 里，下次改动时并过来，有读不出来的部分就把那个文件改名成 `.<文件名>.comments.damaged-<数字>` 留下）；没有批注、改动也看过了就会删掉，不过记着这篇在和哪个会话聊、是从哪次会话存下来的时候，它会留着。内容坏了读不出来时，原文件改名成 `.<笔记文件名>.damaged-<数字>` 留下，另起一个新的 |
| 最近删除 | 前两处各自的 `.trash/`；不会自动清空 |
| 置顶、出现过 agent 笔记的工作区、最近挪过哪些笔记 | `<dsh 主目录>/state/dsh-plugin-agent-note/index.json` |

用别的编辑器改这些文件也可以，打开着的页面会跟着更新。

## 给 agent 的工具

你在笔记页能做的整理和编辑，agent 用下面五个工具也能做，两类笔记都行：

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `note_list` | `in`, `folder`, `query`, `limit`, `offset` | 列出和搜索笔记，包括最近删除里的 |
| `note_write` | `content`，加上 `name`、`folder`、`path` 三选一 | 按名字写自己的草稿；在“我的笔记”里新建；整篇替换已有的笔记，或者写进你刚新建、还空着的那篇 |
| `note_edit` | `path`, `old_string`, `new_string`, `replace_all` | 改笔记里的一段 |
| `note_manage` | `action`，再按动作给 `path`、`folder`、`name`、`file` | 整理，见下 |
| `note_comment` | `action`，再按动作给 `path`、`id`、`outcome`、`text`、`options`、`passage` | 读批注（`list`）、逐条答复（`reply`）、在 agent 的笔记旁边留问题（`ask`） |

`note_manage` 的动作：置顶（`pin`）、取消置顶（`unpin`）、移动（`move`）、删到最近删除（`trash`）、恢复（`restore`）、新建文件夹（`create_folder`）、重命名文件夹（`rename_folder`）、删除文件夹（`delete_folder`，里面的笔记进最近删除；还放着别的文件时，文件夹会留下）、添加图片（`add_picture`，返回写进正文的地址）。

有两件事留给你：**永久删除和清空最近删除**，因为删了就找不回来；**关掉批注、确认改动**，因为看没看过只有你知道。

- 有些模型是通过别的插件接进来的，默认拿不到这些工具，只能回答，改不了笔记，批注也会停在“Agent 没有答复”。比如 Antigravity，要在它的插件里打开工具桥，并且会话用标准模式。从笔记页的对话框发消息、在标签页里发批注时，要去的如果是 PTC 模式的这种会话，发送前会提醒，可以直接换成新会话。
- dsh 的聊天模式只给 agent 联网工具，哪家模型都用不上笔记工具。
- 和笔记页一样，`note_list` 会列出所有工作区的 agent 笔记，不只是当前会话的。
- 工具说明里要求 agent 只在你需要时才动“我的笔记”。这是一句嘱咐，不是权限开关；只读会话里则什么都改不了。
- 读笔记直接用 dsh 自带的 `read`，看图用 `read_image`。

## 谁也不会覆盖谁

- 笔记在 agent 上次看过之后变了，它要改、要删都会被拒绝，同时拿到最新的全文，看过再决定；太长的（四万字以上）要先用 `read` 重新读取，用不了 `read` 的模型改不了这么长的笔记。两类笔记都一样。
- dsh 自带的 `write`、`edit`、`apply_patch` 只能改 agent 的笔记；“我的笔记”和两处最近删除里的文件，它们改不了，也不能用它们直接删掉、挪走任何一篇笔记，或者去改批注文件。读取不受限制。
- 笔记上还有你的批注没答复时，agent 不能把它删到最近删除，连着所在的文件夹一起删也不行。
- 你正在编辑时文件被别人改了：没有未保存的内容就直接显示新版本，光标不动；有的话停止自动保存，由你选保留哪一版。
- 你正在写的笔记被 agent 挪到别处、或者它的文件夹改了名：页面跟过去接着存，光标、撤销、写了一半的话都在。

对 agent 的限制只管笔记，不管工作区里的其他 `.md` 文件；你在编辑那些文件时遇到冲突，同样会停下来让你选。`bash` 只受 dsh 沙箱限制，在“完全权限”模式下可以绕过这些限制。

## 代码

怎么分文件夹、怎么构建和测试，见[仓库说明](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/README.md#代码怎么放)。`src/` 里：

| 位置 | 内容 |
| --- | --- |
| `host/agent-tools/` | 给 agent 的五个工具；防覆盖，管住 dsh 自带的文件工具；记下它们改了哪些笔记 |
| `host/disk/library.ts` | 笔记库：列表、文件夹、图片、移动、删除、恢复 |
| `host/disk/margin.ts`、`merge.ts` | 笔记旁边的隐藏文件：批注，和 agent 改动之前的正文；再把你后来写的合进去 |
| `host/route.ts`、`host/changes.ts` | 页面用的接口，文件变化的通知 |
| `both/` | dsh 和页面都要守的规则：笔记放哪、叫什么，图片地址，标题和摘要，工具做完后回的话 |
| `client/notes-page/`、`client/sidebar-tab/` | 笔记页、会话右侧的标签页 |
| `client/open-note/` | 一篇打开的笔记和它的右栏，上面两处共用；标签页里批注下面的发送栏 |
| `client/in-conversations/` | 会话里怎么显示笔记：工具卡片、发出去的批注、“存成笔记” |
| `client/note-to-agent/` | 把一篇笔记交给对话框和发送：带上哪些批注和选段，写成一条什么样的消息，发出去以后在笔记旁边记下 |
| `client/library.ts`、`moves.ts`、`begun.ts` | 几处页面共用的：笔记列表，笔记被挪走时跟过去，写到一半还没发的 |
| `client/api.ts`、`talk-slots.ts` | 调用 dsh 那一半的接口；把上面这些放进 dsh 的会话页 |

批注的规则、卡片和消息的写法，用的是[批注插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-comments/README.md#代码)里的，打包时各带一份。编辑器和对话框不打包，用的是一起装上的那两个插件里正在运行的，怎么接见[编辑器](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md#给别的插件用)和[快速对话插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/quick-chat/README.md#用在别的插件里)。

## 许可

[MIT](LICENSE)。构建出的 `client.js` 里包含的第三方代码，许可证在它旁边的 `THIRD-PARTY-LICENSES.txt`。
