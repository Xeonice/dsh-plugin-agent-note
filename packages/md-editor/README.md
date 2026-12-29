# dsh-plugin-md-editor

让 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）可以直接编辑工作区里的 `.md` 文件。在右侧的文件树、会话里的文件链接等处点开 `.md`，看到的就是编辑器。

它只管打开、编辑和保存已有的文件；新建、移动、删除仍用 dsh 或你自己的工具。[批注插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-comments/README.md)和[笔记插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/agent-note/README.md)建立在它之上，装它们时会一起装上。

## 编辑

编辑器是 [Tiptap](https://github.com/ueberdosis/tiptap)，直接在排好版的正文里写，没有源码和预览两个模式。标题、列表、清单、引用、粗体和代码也可以直接输入 Markdown：`# `、`- `、`[ ] `、`> `、`**粗体**`、三个反引号。

在行首或空格后输入 `/` 会弹出菜单，可以插入标题、清单、表格等，接着打字就能筛选，中文、拼音、首字母和英文都认。中文键盘上的 `、` 在行首也算。

工具栏的“A”打开颜色面板，上排是字体颜色，下排是背景色，各有灰、红、橙、黄、绿、蓝、紫七色，深浅随主题变。先选中文字再选颜色，选完一个可以接着选另一个；没有选中时，对接着输入的文字生效。

代码块顶上写着语言，点它可以搜索、更换，右边的按钮复制整段代码。输入 ` ```javascript ` 再按回车或空格，就成为带高亮的代码块；`js`、`C++` 这类写法和 `~~~` 也认，中文键盘打出来的 `···` 按回车同样有效。高亮用的是 dsh 自带的那一套，约 60 种语言；不认识的语言照样保存，只是没有颜色。在代码里 Tab 用来缩进，先按 Esc 再按 Tab 就离开代码：先到它顶上的两个按钮，再离开编辑器。

粘贴 Markdown 会变成格式，用 Shift 粘贴则保持原样。

常用的快捷键（`⌘I` 斜体、`⌘E` 行内代码等）都能用。dsh 桌面版把 `⌘B` 留给了自己的侧边栏，编辑器收不到，加粗请用工具栏或 `**粗体**`；也可以在 dsh 的“快捷键”里给侧边栏换一个键。别的插件占用的键同理。

## 保存

停下来不到半秒就自动保存，状态显示在文件路径右边。没来得及存就退出了 dsh 的，下次打开 dsh 时补存。

- 只有你改过的段落会重写，其余部分一个字节都不变，包括换行符和文件开头的 BOM。编辑器没有对应格式的内容（frontmatter、HTML 等）显示为源码块，可以照样改。
- 正在编辑时文件被 agent 或别的程序改了：没有未保存的内容就直接显示新版本，你的光标留在原处；有的话停止自动保存，由你选保留哪一版。撤销只撤你自己的修改，如果某一步会把别人后来写的内容一起带走，撤销就停在那一步之前。
- 反过来，你改过之后 agent 会不会先重新读取再动手，由 dsh 自己的设置决定，这个插件不管。

磁盘上始终是普通的 Markdown。Markdown 没有颜色的写法，所以颜色存成 HTML：`<span style="color:red">红字</span>`、`<mark>黄底</mark>`、`<mark style="background-color:lightgreen">绿底</mark>`。文件里已经这样写的，编辑器就会显示；七色以外的颜色显示成最接近的一种，黑色和白色按没有颜色显示，文件里都保持原样。代码块的语言按 [CommonMark](https://spec.commonmark.org/0.31.2/#fenced-code-blocks) 的惯例取围栏后的第一个词，更换语言只改这个词，` ```js title="a.js" ` 后面的部分和围栏的写法都不变。

## 做不到的

- 文件里已有的图片会显示，但不能往里添加图片。
- 工作区以外的文件只能查看，经链接指到外面的也一样。
- 链接（比如 `CLAUDE.md` 指向 `AGENTS.md`）可以编辑，但 dsh 不监视链接：上方会有一条它自己的提示，别人改了内容要点提示里的“重新载入”才会显示。没显示时接着改也不会覆盖，会照常让你选。
- 超过 1 MB 或不是 UTF-8 的文件打不开。

超过 1 MB 的文件，以及只想看不想改的时候，可以点路径右边的“编辑”，换回 dsh 自带的 Markdown 预览或纯文本。

## 安装

需要 dsh 0.3（0.3.0 的预览版也行，0.4 还不行）和 pnpm，Node.js 按 dsh 要求的版本就行。只装编辑器，不装笔记：

```sh
dsh plugin --profile web add dsh-plugin-md-editor
```

装完最后如果提示 `peer dependencies have issues`，可以忽略：那几个包由 dsh 自己提供。

更新时换成 `dsh-plugin-md-editor@latest` 再运行一次，然后重启 dsh。新版发布不到一天时，pnpm 可能还给旧版，把 `latest` 换成版本号（如 `@0.6.1`）就行。每一版改了什么，见 [Releases](https://github.com/Xeonice/dsh-plugin-agent-note/releases)。

桌面版在客户端的“插件 → 添加插件”里填 `dsh-plugin-md-editor` 安装。更新时在插件页点开它，按“更新到…”。笔记或批注插件也装着的，先把它们和编辑器都停用，逐个更新完再都打开：有一个还开着，dsh 就会拒绝更新，还会把正在更新的那个关掉。npm 装的 `dsh` 管不了桌面版；想用命令的话，在客户端菜单的“管理 dsh 命令…”里装上它自带的那个，退出客户端后再运行，profile 是 `desktop`。

或者从源码装，在仓库里：

```sh
pnpm install          # 顺带构建 lib/
dsh plugin --profile web add "$PWD/packages/md-editor"
```

卸载：`dsh plugin --profile web remove dsh-plugin-md-editor`。在客户端里卸的话，笔记或批注插件也装着的，先把它们停用，不然会卸载失败。

## 给别的插件用

浏览器端从 `dsh-plugin-md-editor/client` 引入编辑器和文件的自动保存，并在自己的 `package.json` 里写上，这样用的是 dsh 已经加载的那一份：

```json
{ "dsh": { "client": { "external": ["dsh-plugin-md-editor/client"] } } }
```

这不会替你装上编辑器。要么像笔记插件那样把它一起带上：写进自己的 `dependencies`，并在自己的 [`cordis.patch.yml`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/agent-note/cordis.patch.yml) 里加上 `id: md-editor`、`name: dsh-plugin-md-editor` 这一项；要么请用户另外安装。服务端和页面两边的 `inject` 里都写上 `mdEditor`，编辑器停用时你的插件会跟着停下。

读写哪里由使用者提供（`DocumentIo`），是否能添加图片也是（`Pictures`）。想在正文里显示批注、标出别人改了哪里、在选中文字旁边加按钮，把一个 `Remarks` 交给 `DocumentView`：它只负责画和定位，批注和改动之前的正文存在哪里由你决定。笔记插件的 [`client/open-note/`](https://github.com/Xeonice/dsh-plugin-agent-note/tree/master/packages/agent-note/src/client/open-note) 就是例子。

想在编辑器打开的普通 `.md` 上加东西，不用自己开标签页，注册到这两个位置（slot）就行，类型从 `dsh-plugin-md-editor/client` 引入。没有插件用到时，编辑器和原来一样：

| 位置 | 在哪儿 | 能拿到 |
| --- | --- | --- |
| `md-editor.file.action` | 路径那一行，“已保存”和刷新之间 | `address`、`document` |
| `md-editor.file.side` | 正文旁边，放在哪、多大由你的样式决定；外层是名为 `md-editor-file` 的 container，可以按标签页的宽度换布局 | `address`、`path`、`document`、`remarks` |

`remarks` 是这个标签页的 `Remarks`；用 `remarks.offer()` 在选中文字旁边加按钮。[批注插件](https://github.com/Xeonice/dsh-plugin-agent-note/tree/master/packages/md-comments/src/client)就是这么做的。

## 代码

怎么分文件夹、怎么构建和测试，见[仓库说明](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/README.md#代码怎么放)。`src/` 里：

| 位置 | 内容 |
| --- | --- |
| `host.ts` | 读写工作区里的 `.md` |
| `client.ts` | 接进 dsh；它导出的，就是别的插件能用的编辑器 |
| `both/` | 页面用的接口叫什么 |
| `shared-with-plugins/` | 别的插件也用、打包时各带一份的：检查请求、报错、读文本，按路径找文件，哪些算 Markdown 文件，按文字找回一段话，画图标，把样式放进页面 |
| `client/open-file/` | 文件标签页，自动保存和冲突 |
| `client/editor/`、`client/menus/`、`client/code-blocks/` | 编辑器；工具栏、`/` 菜单和颜色；代码块 |
| `client/markdown/` | Markdown 的读入和写回 |
| `client/comments-and-changes/` | 批注和改动：`remarks.ts` 是给别的插件用的，`comments.ts` 让批注跟着它那段文字走，`changes.ts` 比较并退回 |

## 许可

[MIT](LICENSE)。构建出的 `client.js` 里包含的第三方代码，许可证在它旁边的 `THIRD-PARTY-LICENSES.txt`。
