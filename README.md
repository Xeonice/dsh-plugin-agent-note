# dsh-plugin-agent-note

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）用的 Markdown 笔记插件，Web 版和桌面版都能装。左边栏多一个“笔记”页，里面分两类：

- **我的笔记**：你自己的笔记库，有文件夹、置顶、搜索和最近删除。agent 不能改。
- **Agent 的笔记**：agent 自己写、自己清理的草稿，按工作区分开。你可以看、可以改；想长期留下的，移到“我的笔记”。

页面左边只有一栏：上面是文件夹、Agent 的笔记和最近删除，下面是选中那一项里的笔记。点标题可以收起上面的文件夹，下次打开还是你上次的样子；要专心写时，整栏也能收起来，只留正文。

agent 需要你拿主意时，会在会话右侧打开那篇笔记，等你改完确认，再拿着改完的全文继续。

## 两个插件

仓库里有两个插件，笔记建立在编辑器之上：

| 插件 | 作用 |
| --- | --- |
| [`dsh-plugin-md-editor`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md) | 编辑器。工作区里的 `.md` 文件点开就能改，自动保存；不管新建、移动和删除，也没有给 agent 的工具 |
| `dsh-plugin-agent-note` | 包含上面这个，再加上笔记的存放、管理页、给 agent 的工具和确认面板 |

装笔记插件会一起装上编辑器；只想编辑 `.md` 的话，可以[单独装编辑器](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md#安装)，两个都装也只会加载一次（更新时请两个一起更新）。插件页的“包含的组件”里能看到这两个，停用编辑器时笔记也会一起停用；两个都单独装了的话，那里的编辑器开关点不了，请用各自插件顶部的开关，只关编辑器不会停，因为笔记还要用它。

怎么写、怎么存成 Markdown，见[编辑器的说明](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md#编辑)。

笔记里多一样：可以添加图片。有四种放法：工具栏的图片按钮、`/图片`、粘贴截图、把文件拖进正文。支持 PNG、JPEG、GIF 和 WebP，单张不超过 20 MB。

## 安装

需要 dsh `>=0.3.0-rc.4 <0.4.0` 和 pnpm，Node.js 按 dsh 要求的版本就行。

```sh
dsh plugin --profile web add dsh-plugin-agent-note
dsh --profile web
```

装完最后如果提示 `peer dependencies have issues`，可以忽略：那几个包由 dsh 自己提供。

更新时换成 `dsh-plugin-agent-note@latest` 再运行一次，然后重启 dsh。新版发布不到一天时，pnpm 可能还给旧版，把 `latest` 换成版本号（如 `@0.2.1`）就行。每一版改了什么，见 [Releases](https://github.com/Xeonice/dsh-plugin-agent-note/releases)。

桌面版在客户端的“插件 → 添加插件”里填 `dsh-plugin-agent-note` 安装。npm 装的 `dsh` 管不了桌面版；想用命令的话，在客户端菜单的“管理 dsh 命令…”里装上它自带的那个，退出客户端后再运行，profile 是 `desktop`。

或者从源码装：

```sh
pnpm install          # 顺带构建 lib/
dsh plugin --profile web add "$PWD"
```

卸载：`dsh plugin --profile web remove dsh-plugin-agent-note`。笔记文件会留下。

## 文件在哪

| 内容 | 位置 |
| --- | --- |
| 我的笔记 | `<dsh 主目录>/data/dsh-plugin-agent-note/notes/`，文件夹就是目录 |
| Agent 的笔记 | `<工作区>/.dsh/notes/<名字>.md`；不想提交进 git 的话，请自行忽略这个目录 |
| 图片 | 上面两处各自的 `.assets/`，正文里写的是相对地址。永久删除笔记时，它正文里的图如果没有别处用到，会一起删掉；先前就从正文里拿掉的图，文件会留下 |
| 最近删除 | 前两处各自的 `.trash/`；不会自动清空 |
| 置顶、出现过 agent 笔记的工作区 | `<dsh 主目录>/state/dsh-plugin-agent-note/index.json` |

用别的编辑器改这些文件也可以，打开着的页面会跟着更新。

## 给 agent 的工具

| 工具 | 参数 | 是否等待用户 | 作用 |
| --- | --- | --- | --- |
| `note_write` | `name`, `content` | 否 | 新建笔记，或整篇替换 |
| `note_review` | `name`, `question` | 是 | 在会话右侧打开笔记，等用户决定 |
| `note_delete` | `name` | 否 | 把用完的笔记移到最近删除 |

`note_review` 返回：

- `decision`：`confirmed`（确认）、`changes_requested`（退回修改）、`dismissed`（用户关掉了，本轮随即结束）。只有 `confirmed` 算同意。
- `content`：此刻的全文，包含用户的修改。确认期间笔记被用户移走或删掉的话，没有这个字段。
- `changed`：和 agent 上次看到的版本相比有没有变。
- `feedback`：用户附的说明，没写就没有这个字段。

读取、局部修改和查找没有另做工具，直接用 dsh 自带的 `read`、`edit`、`glob`、`grep`。

agent 想在笔记里放图，就把图片文件放进工作区的 `.dsh/notes/.assets/`，正文写 `![说明](.assets/文件名.png)`；要看图则用 dsh 自带的 `read_image`。

## 谁也不会覆盖谁

- agent 的笔记在它上次看过之后变了，`note_write`、`note_delete` 以及 dsh 自带的 `write`、`edit` 都会被拒绝，agent 得先重新读取。
- dsh 自带的文件工具不能改“我的笔记”，读取不受限制。
- 你正在编辑时文件被别人改了：没有未保存的内容就直接显示新版本，光标不动；有的话停止自动保存，由你选保留哪一版。冲突没解决之前不能确认。
- 点确认时，还没自动保存的输入会先写入磁盘，再答复 agent。

对 agent 的限制只管笔记，不管工作区里的其他 `.md` 文件；你在编辑那些文件时遇到冲突，同样会停下来让你选。`bash` 只受 dsh 沙箱限制，在“完全权限”模式下可以绕过这些限制。

## 开发

```sh
pnpm typecheck
pnpm test
pnpm build            # 改完要重启 dsh
```

| 文件 | 内容 |
| --- | --- |
| `src/tools.ts` | 给 agent 的三个工具 |
| `src/guard.ts` | 防覆盖、保护“我的笔记” |
| `src/library.ts` | 笔记库：列表、文件夹、图片、移动、删除、恢复 |
| `src/route.ts`、`src/changes.ts` | 页面用的接口，文件变化的通知 |
| `src/client/` | 笔记页、会话右侧的标签页、确认面板 |
| `packages/md-editor/` | 编辑器插件，[文件说明](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md#给别的插件用) |

## 许可

[MIT](LICENSE)。构建出的 `client.js` 里包含的第三方代码，许可证在它旁边的 `THIRD-PARTY-LICENSES.txt`。
