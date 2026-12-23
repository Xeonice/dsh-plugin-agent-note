# dsh-plugin-agent-note

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）Web 版用的 Markdown 笔记插件。左边栏多一个“笔记”页，里面分两类：

- **我的笔记**：你自己的笔记库，有文件夹、置顶、搜索和最近删除。agent 不能改。
- **Agent 的笔记**：agent 自己写、自己清理的草稿，按工作区分开。你可以看、可以改；想长期留下的，移到“我的笔记”。

页面左边只有一栏：上面是文件夹、Agent 的笔记和最近删除，下面是选中那一项里的笔记。点标题可以收起上面的文件夹，下次打开还是你上次的样子；要专心写时，整栏也能收起来，只留正文。

agent 需要你拿主意时，会在会话右侧打开那篇笔记，等你改完确认，再拿着改完的全文继续。

## 编辑器

编辑器是 [Tiptap](https://github.com/ueberdosis/tiptap)，直接在排好版的正文里写，没有源码和预览两个模式。标题、列表、清单、引用、粗体和代码也可以直接输入 Markdown：`# `、`- `、`[ ] `、`> `、`**粗体**`、三个反引号。

在行首或空格后输入 `/` 会弹出菜单，可以插入标题、清单、表格、图片等，接着打字就能筛选，中文、拼音、首字母和英文都认。中文键盘上的 `、` 在行首也算。

图片有四种放法：工具栏的图片按钮、`/图片`、粘贴截图、把文件拖进正文。支持 PNG、JPEG、GIF 和 WebP，单张不超过 20 MB。

工具栏的“A”打开颜色面板，上排是字体颜色，下排是背景色，各有灰、红、橙、黄、绿、蓝、紫七色，深浅随主题变。先选中文字再选颜色，选完一个可以接着选另一个；没有选中时，对接着输入的文字生效。

代码块顶上写着语言，点它可以搜索、更换，右边的按钮复制整段代码。输入 ` ```javascript ` 再按回车或空格，就成为带高亮的代码块；`js`、`C++` 这类写法和 `~~~` 也认，中文键盘打出来的 `···` 按回车同样有效。高亮用的是 dsh 自带的那一套，约 60 种语言；不认识的语言照样保存，只是没有颜色。在代码里 Tab 用来缩进，先按 Esc 再按 Tab 就离开代码：先到它顶上的两个按钮，再离开编辑器。

粘贴 Markdown 会变成格式，用 Shift 粘贴则保持原样。

磁盘上始终是普通的 Markdown。Markdown 没有颜色的写法，所以颜色存成 HTML：`<span style="color:red">红字</span>`、`<mark>黄底</mark>`、`<mark style="background-color:lightgreen">绿底</mark>`。agent 照这样写，编辑器就会显示；七色以外的颜色显示成最接近的一种，文件里保持原样。代码块的语言按 [CommonMark](https://spec.commonmark.org/0.31.2/#fenced-code-blocks) 的惯例取围栏后的第一个词，更换语言只改这个词，` ```js title="a.js" ` 后面的部分和围栏的写法都不变。

只有你改过的段落会重写，其余部分一个字节都不变。编辑器没有对应格式的内容（frontmatter、HTML 等）显示为源码块，可以照样改。

## 安装

需要 dsh `>=0.3.0-rc.4 <0.4.0`，Node.js 22 以上。

```sh
pnpm install          # 顺带构建 lib/
dsh plugin --profile web add "$PWD"
dsh --profile web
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

以上规则管的是文件工具。`bash` 只受 dsh 沙箱限制，在“完全访问”模式下可以绕过它们。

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
| `src/client/editor/` | 编辑器、`/` 菜单、图片和颜色，Markdown 的读入和写回 |

## 许可

[MIT](LICENSE)
