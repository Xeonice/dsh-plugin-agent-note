# dsh-plugin-quick-chat

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（dsh）用的快速对话，Web 版和桌面版都能装。右侧栏里开着文件或网址时，它在那一页底下露出一个小对话框；别的时候收成窗口右下角的圆钮，点开就是它。看着代码、PDF、表格、终端或 agent 的回答，想问一句，不用离开，也不会打断左边的会话。

它单独装就能用。装了[批注插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-comments/README.md)，还能把写好的批注一起带上；[笔记插件](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/agent-note/README.md)是把它、编辑器和批注合在一起的集成插件，装笔记就会一起装上，笔记上的对话框用的也是它。

## 怎么问

- **问正开着的**：在右侧栏打开文件或网址，对话框就在它底下，已经带上它，直接写就行。还没写字时换看别的文件，带的也跟着换；写了字、加了东西或点了叉，就定住不换了。终端、改动这些标签页旁边它不会自己出来，点圆钮。
- **写字的地方就是 dsh 自己的输入框**：`@` 点名文件和会话，`/` 用命令，下面一排选发到哪个会话、权限和模型，权限是一个盾牌图标，鼠标停上去说现在是哪一档。别的插件加在输入框里的按钮也在这一排；它们加在输入框上方的内容不在这里显示，到会话页看。像 `/model` 这样由 dsh 自己做的命令，不会把带上的东西一起发出去，它们留在框里。
- **问选中的**：在文件、终端或会话里选中一段，点旁边的“问这段”。它会带着出处变成一个标签，比如“fetch-statement.ts 第 77–79 行”“对账报告.pdf 第 1 页”“差异.xlsx Sheet1!A2:C5”。可以从几个地方各选几段，攒好了一起问；点文件的标签会回到那一处。
- **电脑里的文件**：用加号选，粘贴，或者拖到框里，图片和别的文件都行。
- **批注**：装了批注插件的话，开着批注栏的 `.md` 还没发的批注，点进对话框就会带上，不写字也能发。这时批注栏里的“发送”先收起来，把批注全部去掉或收起对话框就回来。去掉只是这次不带，批注还在文件上。

带的东西多了也只占一排：文件能露几个名字就露几个，其余收成“还有 3 个”；选中的几处和批注各写一个数。点开能看到全部，点一条回到原处，点叉单独去掉，也能一次全部去掉。

默认发到新会话，左边输入框里写了一半的话不动。下面一排可以改选已有的会话。选左边正开着的那个，写好的话和带上的东西就搬进左边的输入框，接在原来的话后面，在那里接着写。批注不搬，仍留在文件旁的批注栏里，点栏底下的“发送”就发到左边。

## 收起以后

点右下角的箭头，或者光标在输入框里时按 Esc，整个框收成圆钮。在一个文件旁边收起，只对那个标签页有效，换到别的文件它还会出来。写了一半的话和攒下的都留着，退出 dsh 再打开也在（图片不留；网页版里从电脑加的别的文件，刷新页面就没了，要重新加）。

圆钮上的数字是攒了几样，转圈是还在做，圆点是有新的回答或在等你。看过的回答收起以后，再打开是新会话；要接着聊，从下面一排选回那个会话。切到插件页这类没有会话的页面时，它会自己收起。

在文件旁边，它底下的内容会多留一截空白，滚到最后不会被它盖住。别的地方它会让开 dsh 的输入框；还是挡住了就拖走，双击上沿放回原处。

## 出处能说多细

看是在哪里选的：

| 在哪里选的 | 说到哪一步 |
| --- | --- |
| 代码、纯文本 | 第几行 |
| PDF、Word、PPT | 第几页 |
| 表格 | 哪张表的哪几格 |
| `.md` | dsh 自带的预览里是约第几行；装了[编辑器](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/md-editor/README.md)，是在哪个标题下面 |
| 终端、会话 | 哪一个 |

选不了的：

- 桌面版在插件页开着实验性的“Office 只读预览”时，Word、PPT 和表格里选不了一段，只能整个文件一起问。
- 网页里选中的文字读不到，要问哪一段，请自己贴进来。

## 安装

需要 dsh 0.3（0.3.0 的预览版也行，0.4 还不行）和 pnpm，Node.js 按 dsh 要求的版本就行。已经装了笔记插件的不用再装，它们是一起装上的。

```sh
dsh plugin --profile web add dsh-plugin-quick-chat
```

装完最后如果提示 `peer dependencies have issues`，可以忽略：那几个包由 dsh 自己提供。桌面版在客户端的“插件 → 添加插件”里填 `dsh-plugin-quick-chat`。更新时在插件页点开它，按“更新到…”。笔记插件也装着的，先把两个都停用，逐个更新完再都打开：有一个还开着，dsh 就会拒绝更新，还会把正在更新的那个关掉。

笔记插件是 0.4.0 或更早的话，这个插件会让开，装了也不出现，免得和笔记自带的对话框打架：0.4.0 自带圆钮，0.3 只有笔记页上的那个。把笔记更新到同一个版本就好。

或者从源码装，在仓库里：

```sh
pnpm install          # 顺带构建 lib/
dsh plugin --profile web add "$PWD/packages/quick-chat"
```

卸载：`dsh plugin --profile web remove dsh-plugin-quick-chat`。发过的会话都在 dsh 里，不受影响。在客户端里卸的话，笔记也装着的，先把笔记停用，不然会卸载失败。

## 用在别的插件里

它把自己放在页面那一半的 `ctx.quickChat` 里，能做的写在 `client/face.tsx`：

| 名字 | 作用 |
| --- | --- |
| `Box` | 在你自己的页面上放一个对话框。问的是什么（`Subject`）、放在哪、怎么收（`Setting`）由你给 |
| `deliver` | 不用对话框，直接发一条消息 |
| `talk` | 有哪些会话、上次发到哪个、正在发的那条怎么样了 |
| `join` | 说明哪一页上已经有你自己的对话框，圆钮就不在那里出现；agent 的话怎么念，比如把文件名换成标题 |

有两种接法，看你的插件离不离得开它：

- **离不开的，把它一起带上。** 笔记插件就是这样：写进自己的 `dependencies`，在 [`cordis.patch.yml`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/agent-note/cordis.patch.yml) 里加上 `id: quick-chat`、`name: dsh-plugin-quick-chat` 这一项，`package.json` 的 `dsh.client.external` 里写上 `dsh-plugin-quick-chat/client`，服务端和页面两边的 `inject` 里都写上 `quickChat`。它停用时，你的插件会跟着停下。怎么用，见 [`client/open-note/talking.tsx`](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/packages/agent-note/src/client/open-note/talking.tsx)。
- **可有可无的，用到时再等。** 在页面那一半用 `ctx.inject(['quickChat'], …)`，它停用时只有你的那一段停下。这时从 `dsh-plugin-quick-chat/client` 只能引用类型（`import type`），不然它一停用，你的插件也加载不了。

## 代码

怎么分文件夹、怎么构建和测试，见[仓库说明](https://github.com/Xeonice/dsh-plugin-agent-note/blob/master/README.md#代码怎么放)。它做的事全在网页里；服务端那一半 `host.ts` 只报出 `quickChat` 这个名字，让离不开它的插件等它。`src/` 里：

| 位置 | 内容 |
| --- | --- |
| `client/chat-box/` | 对话框：拖动和位置，把 dsh 的输入框重新排版，里面的那一行或整段对话；带上的东西怎么收成一排，在 `tags/`。它不知道自己开在什么上面，只认 `shared-with-plugins/` 里 `subject.ts` 和 `setting.ts` 说的那几样 |
| `client/sending/` | 有哪些会话、发到哪个，把消息发过去，失败了怎么说。所有的消息走同一条路，只有 `/` 命令交给 dsh 自己。dsh 的输入框要有会话才有，所以每个工作区先备着一个空会话（`blanks.ts`）；同一个输入框，对话框和左边的页面怎么轮着用，在 `seats.ts` |
| `client/window-box/` | 圆钮和它的对话框：什么时候自己出来（`by-itself.ts`），“问这段”，攒下的文件、选段、图片和批注，写成一条什么样的消息，再从消息里认出来 |
| `client/looking-at/` | 右侧栏正开着什么，在文件、终端和会话里选中了哪一段；把它标出来，不让对话框挡住。每种查看器一个文件，在 `viewers/` |
| `client/face.tsx`、`client/guests.ts` | 别的插件用的 `ctx.quickChat`，和它们告诉对话框的事 |
| `client/browser-keys.ts` | 浏览器里存东西用的名字。它们以 `agent-notes.` 开头，是因为对话框以前在笔记插件里；改了名，大家写了一半的话就丢了 |
| `client/older-notes.ts` | 碰上自带圆钮的旧版笔记时让开 |
| `shared-with-plugins/` | 别的插件也用、打包时各带一份的：问的是什么、放在哪、一条消息里有什么 |

## 许可

[MIT](LICENSE)。构建出的 `client.js` 里包含的第三方代码，许可证在它旁边的 `THIRD-PARTY-LICENSES.txt`。
