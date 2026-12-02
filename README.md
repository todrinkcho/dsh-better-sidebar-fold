# 侧栏折叠（sidebar-fold）

把内置的侧栏「工作区 / 会话」列表换成折叠版：默认只展开最近使用的 3 个工作区，每个工作区默认只显示 3 个会话，其余收进「展开其余 N 个…」一行。

浏览器半边是 `@deepseek-ai/dsh-client-ui-workspace@0.2.2-rc.5` 的**源码 fork**（MIT）：`src/client/` 是上游源码 + 本插件改动，`lib/client.js` 由 esbuild 构建生成。来源、commit、逐字校验哈希、改动清单、升级同步步骤都在 [`UPSTREAM.md`](UPSTREAM.md)。

- GitHub：<https://github.com/todrinkcho/dsh-better-sidebar-fold>
- 仓库只跟踪源码、脚本、文档和**当前**构建产物 `lib/client.js`；`.legacy` / `.prev` / `.next` 与 `vendor/client.pristine.js` 是本地回滚/对照副本，已在 `.gitignore` 里。克隆后如需重建：`npm install && node scripts/build.mjs`。

## 安装（npm）

0.6.1 起也发到了 npm，Mac / Windows / Linux 同一套：

```bash
dsh plugin --profile desktop add @todrink/dsh-better-sidebar-fold@0.6.1
```

或在 DSH 的 **插件 → 添加插件** 里填包名，装完 **完全退出并重启** DSH。也可以继续用源码目录 link 安装。

macOS 上它和 Windows 走同一个 Web 客户端，没有平台专属代码；但本包强耦合 DSH `0.2.2-rc.5` 的 slot / 服务名，升级 DSH 后先看 `UPSTREAM.md` 再装。若重启后左侧栏空白，先移除本 bundle 并检查 profile 的 `cordis.patch.yml` 是否残留 `ui-workspace: disabled: true`。

## 安装影响、风险与恢复（给使用者）

**它会改变什么**

- bundle patch 把官方左侧栏的 `ui-workspace` 行置为 `disabled: true`，插入本包；官方工作区组件不再运行，同一时间只能有一个接管者。
- 客户端接管 `sidebar.workspaces` 槽位，并注册 `uiWorkspace` 服务、会话行 action 槽、右键菜单项、快捷键、重命名/归档对话框、工作区选择器和 8 语言文案。官方原有的新建、打开、重命名、分叉、归档、搜索、工作区增删改、拖拽、目录选择都保留，只改变列表的折叠、置顶和状态点呈现。
- 视图状态只存本机 localStorage（`dsh.workspace.view.v5`：展开、手动顺序、归档过滤、置顶工作区），不跨设备；Host 的会话置顶/归档仍是全局的。
- Host 半边是空 `apply`；不联网、不读文件、不起后台任务、没有 `postinstall`/`prepare` 安装脚本。只有你点按钮时才调用 DSH 原有的 Host 接口。

**主要风险**

| 风险 | 说明 | 怎么规避/恢复 |
|---|---|---|
| 加载失败（影响最大） | 本包完整接管 `sidebar.workspaces` 并注册 `uiWorkspace`；bundle 在启动时加载/求值失败时没有官方后备 UI，依赖 `uiWorkspace` 的插件可能停在 pending，严重时 DSH Web 起不来（本机历史上两次 web-boot 崩溃就是这条链） | 用 `node scripts/build.mjs` 产出的、通过 `test-hidden-dots.mjs` 的产物；升级 DSH 后先验证再装；出问题按下面「卸载」处理 |
| 版本耦合 | 服务名、slot 契约、模块表 id 都对着 DSH `0.2.2-rc.5`；`engines.dsh` 声明为 `>=0.2.2-rc.5 <0.3.0`，明显不兼容的版本会被安装器挡住 | 升级 DSH 前看 `UPSTREAM.md` 的同步步骤，不要直接套新版本 |
| 与其它侧栏接管者互斥 | 另一个插件若也接管 `sidebar.workspaces`（完整替换侧栏类），会重复注册或后加载覆盖 | 同一 profile 只启用一个侧栏实现 |
| DOM 级插件不适配 | 通过 slot 扩展的插件正常；直接按官方组件 class/DOM 找节点的插件可能失效，因为本包 CSS module 类名是构建时哈希的 | 装前确认对方通过 slot 而不是 DOM 扩展 |
| 行为变化≠数据风险 | 会话会被折进「展开其余」、置顶会话从原分组移到顶部；不会自动归档/删除任何东西，写操作仍走 DSH 原有接口 | 用顶部「置顶」区块和状态点找回；本插件不新增破坏性动作 |

**卸载/恢复**

1. 用 `plugin_manager` 移除本 bundle，重启 DSH；
2. 若左侧栏空了，检查 profile 的 `cordis.patch.yml` 是否还残留 `disabled: ui-workspace`（正常移除 patch 层会恢复官方行；残留就手工删掉这两行）；
3. `link:` 安装还要清 `node_modules` 里的 junction，再重启；
4. 视图状态留在 localStorage，官方 UI 会读回展开/手动顺序，无危害；会话置顶是 Host 全局的，卸载后官方 UI 仍显示为置顶。

## 为什么是「替换」而不是「加装饰」

`sidebar.workspaces` 是 `single` 类型的 slot，整个浏览区（工具条、搜索、分组列表、行菜单、拖拽、新建/重命名/删除工作区、归档、置顶、fork、toast）都由 `@deepseek-ai/dsh-client-ui-workspace` 的一个组件提供。这个包没有给「显示上限 / 默认折叠」留扩展点或配置项，所以本插件以新包名（`@todrink/dsh-better-sidebar-fold`）接管同一个 slot：

- 本包 patch 把内置行 `ui-workspace` 置为 `disabled: true`，并插入本包自己的行；
- 其它插件对 `uiWorkspace` 服务、`sidebar.workspaces.session.row.action` 等 slot 的依赖不变。

## 改动点

| 位置 | 内置行为 | 现在 |
| --- | --- | --- |
| 工作区层级 | 全部平铺展开 | 只渲染最近使用的 3 个（含当前会话所在工作区、无归属分组），其余折叠 |
| 工作区展开后 | 子工作区全部显示 | 只显示最近使用的 3 个子工作区，其余折叠 |
| 每个工作区的会话 | 水位线初始 5，每次「展开其余」+5 | 初始 3，每次 +3 |
| 启动时的展开状态 | 所有分组全部展开 | 只展开「上次关闭时所在会话」的工作区链，其余全部折叠 |
| 新增入口 | — | 「展开其余 N 个工作区」/「收起多余工作区」，子层级同名入口 |
| 完成未读绿点 / 等你处理黄点 / 运行中转圈圈 | 会话行被折叠/移出列表就看不到 | 上浮到最近一个仍显示在屏幕上的工作区行；根工作区被折叠时上浮到「展开其余 N 个工作区」行 |
| 置顶会话 | 只在自己所属工作区分组的最前面；分组被折叠/子工作区被「展开其余」收走，置顶就等于没置顶 | 「置顶」区块固定在侧栏最上方，跨工作区汇总全部置顶会话；原分组不再重复显示。子工作区/折叠分组里的会话也能真正置顶 |
| 置顶工作区 | 内置没有这个概念 | 工作区行悬停出现 📌（或右键菜单「置顶工作区」）：置顶的子工作区被提到根层、置顶的根工作区跳过「展开其余」上限；取消置顶恢复原位 |

钉住规则（优先级高于「最近三个」）：当前会话所在的工作区、以及它到根节点的每一级祖先，永远保留在可见集合里；不会被折叠掉。无归属（Ungrouped）分组也始终可见。置顶工作区同样永远可见，并排在所有分级列表的最前面（最近置顶的在前）。

## 置顶（会话 / 工作区）

### 置顶会话

会话仍是 Host 全局的 `pinnedSessionIds`（跟以前一样用「…」菜单或行内 📌 置顶），区别只在**显示位置**：

- 「置顶」区块固定在侧栏列表最上方，标题行含数量；按 Host 的置顶顺序（最近置顶的在前）排列；
- 置顶会话从原来的工作区分组里移除，所以任何时刻只出现一次；分组被折叠、子工作区被「展开其余」收走、甚至整个祖先链都不可见时，置顶行仍然露着；
- 每行末尾带一个灰色的小工作区名（跨工作区分组后避免同名会话混淆）；悬停卡片仍显示完整路径；
- 在置顶行上点 📌 即取消置顶，会话回到原分组（组内位置由「最近更新 / 手动排序」决定）；
- 置顶行不支持拖拽（它不属于任何单一分组的顺序）；要调整顺序先取消置顶；
- 归档会自动丢掉置顶（Host 行为），归档过滤为「仅显示已归档」时置顶区块自动隐藏。

### 置顶工作区

工作区的置顶是**本浏览器**的布局偏好（Host 没有工作区置顶接口），保存在同一个 `dsh.workspace.view.v5` localStorage 里（字段 `pinnedWorkspaceIds`），所以手机端和桌面端各存各的。

- 入口：工作区行悬停后的 📌 按钮，或工作区行「…」/ 右键菜单里的「置顶工作区 / 取消置顶工作区」；
- 置顶工作区排在根层最前面（最近置顶的在前），不参与「只露最近 3 个」的折叠；
- 「工作区树」结构里，置顶的**子工作区**会被提升到根层显示（连同它自己的子工作区），原父级下不再重复；父级折叠也不影响它；
- 取消置顶后回到原来的层级位置；
- 置顶行有 📌 标记；会话的置顶是 Host 全局的，工作区的置顶是本机局部的，两者互不影响。

## 状态点（黄点 / 绿点 / 转圈圈）上浮

内置的会话行会带状态点，本插件把其中三种也带到工作区行：

- **黄点**（`warning`）：agent 在跑的过程中弹了问题、审批或计划待审，等你回答；
- **绿点**（`done`）：一轮跑完、且你还没打开这个会话；
- **转圈圈**（`ongoing`）：这一轮还在跑（会话行左侧的进行中圈）。

它们只画在会话行上，所以一旦会话被折进「展开其余 N 个会话」、或整个工作区被折叠，就看不见了。

本插件的做法是：把所有「带这三种状态、但当前没被渲染成会话行」的会话，向上找到**最近一个仍然显示在屏幕上**的行，把对应的点画在那里：

- 会话被工作区内的水位线收起（内置最多自动展开 50 行）→ 该工作区行；
- 会话所在的工作区被折叠（`group.expanded === false`）→ 还是该工作区行（这一行本身可见）；
- 工作区被「展开其余 N 个工作区」折叠、或它的父工作区被折叠 → 最近一个可见的祖先工作区行；
- 整条链都折到根之外 → 「展开其余 N 个工作区」这一行。

同一个可见行上多个状态叠加时只显示一个点，优先级 **黄点 > 绿点 > 转圈圈**：要你动手的事比“跑完了”急，比“还在跑”更急。黄点的读屏/悬停文案是「有会话在等你处理」，绿点是「已完成」，转圈圈是「进行中」。打开/回答那个会话后，内置会清掉对应的等待/未读；跑完则从转圈圈变成绿点。

多层嵌套时点只停在**最近一个可见的行**上，不会每层都亮：比如孙子工作区被折叠、子工作区还露着，就停在子工作区；子工作区也被「展开其余」折掉，才继续往外层工作区爬。

子智能体运行数不单独上浮：父会话在跑时已经由转圈圈覆盖，折叠时不额外提示。

## 结构

```
sidebar-fold/
├─ src/                     上游源码 fork（保持 packages/client/ui-workspace/src 的结构）
│  ├─ index.ts              上游 Node 半边（本包不构建，lib/index.js 是等价实现）
│  ├─ client/               index.ts locales.ts tree.ts navigation.ts stores.ts
│  │                        rows/ contract/ session-actions/ toast/ *.module.css
│  ├─ vendor/               本构建需要内联的上游小包（逐字副本，见 src/vendor/README.md）
│  └─ css-modules.d.ts      编辑器/tsc 用的 *.module.css 声明
├─ scripts/
│  ├─ build.mjs             esbuild 打包 + __ModuleLoader__ 包装 + 构建期断言
│  ├─ deploy.mjs            落盘（先备份）与 --rollback
│  ├─ test-hidden-dots.mjs  48 条回归断言（vm 里跑真实渲染函数 + 与旧产物逐 fixture 对比 + 置顶行为）
│  └─ lib/harness.mjs       桩模块环境、fixture、结构序列化/比对
├─ lib/client.js            生成物，不手改（仓库里跟踪的就是这一份）
├─ lib/client.js.legacy     切换前那版（0.4.0 字符串补丁产物），本地回滚/等价回归用，不入库
├─ lib/index.js             Host 半边，空 apply
├─ cordis.patch.yml         关掉内置 ui-workspace，插入本包行
├─ vendor/                  MIT 全文 + 旧 pristine 产物说明（pristine 本地保留，不入库）
└─ UPSTREAM.md              上游来源 / 改动清单 / 同步步骤
```

## 开发与构建

```powershell
npm install                      # 只装 esbuild / clsx 两个 devDependency
node scripts/build.mjs           # 写 lib/client.js（= 直接切换，见下节）
node scripts/build.mjs --out ..\draft\client.js        # 出树构建，不动 lib
node scripts/build.mjs --test-out $env:TEMP\fold-test.js  # 只产测试入口，不碰 lib
node scripts/test-hidden-dots.mjs
```

- esbuild 参数刻意与上游产物对齐：`format=cjs`、`minifyWhitespace/minifySyntax`（**不**混淆标识符，函数名保留）、`jsx=automatic`、`.module.css → local-css`。
- CSS 打进产物内联的 **一个** `<style data-plugin-css="@todrink/dsh-better-sidebar-fold/client.js">`；loader 的 `claimStyles` 会把它登记到本插件名下（HMR 收尾用）。
- **构建期断言**（不过就失败，绝不产出半成品）：
  - 产物里每个 `require("…")` 必须是模块表里的 5 个 id 之一（`react`、`react/jsx-runtime`、`@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-primitives`）——多一个就是运行期白屏；
  - 每个 CSS module 的类名必须在样式表里出现，且被产物引用（esbuild local-css 命名变更会当场失败）；
  - 生成物头部写入上游 MIT banner。
- 生成物与旧产物的 CSS 等价性（2026-11-25 实测）：152 条规则一一对应，差异只有压缩器的写法等价项（`transparent` ↔ `0 0`、`overflow:hidden auto` ↔ `overflow-x/y`、`flex:0 auto` ↔ `0 1 auto`、以及新版多了 `-webkit-mask-image` 前缀）。

## 切换与回退（热替换会拆 UI）

这个包是 `sidebar.workspaces` 的完整实现，很多客户端插件 `inject` 了它提供的 `uiWorkspace` 服务。**运行中直接覆盖 `lib/client.js`** 会触发 client-hmr 级联替换：侧栏/对话槽位可能被拆掉，甚至卡在「Loading plugins…」，通常要重启 DSH 才恢复。历史上两次崩 web boot 都是这条链。

规矩不变：**改了客户端产物就当作「这次要重启 DSH」**，不要只刷新页面。

```powershell
node scripts/deploy.mjs      # 构建到 .next → 语法检查 → 备份当前 → 换入
# 然后重启 DSH
node scripts/deploy.mjs --rollback   # 出问题时恢复上一版，再重启一次
```

`deploy.mjs` 会把换下来的那版放到 `lib/client.js.prev`，另存一份到 `项目文件夹插件/_backup/sidebar-fold-<时间戳>-pre-deploy/`。
最坏情况（连页面都起不来）：`plugin_manager` 里把 `include:sidebar-fold` 置 `enabled: false`，或把 `lib/client.js.legacy` 拷回 `lib/client.js`，然后重启。

## 上游许可

`src/`（含 `src/vendor/`）与 `lib/client.js` 是 `@deepseek-ai/dsh-client-ui-workspace@0.2.2-rc.5` 的源码副本与**修改版**，上游采用 **MIT** 许可（Copyright (c) 2026 DeepSeek），MIT 要求「随所有副本或实质部分保留版权声明与许可全文」，因此：

- `vendor/LICENSE` —— 上游 MIT 全文，随包发布（`files` 里保留）；
- `UPSTREAM.md` —— 来源（包名 / 版本 / tag / commit / 哈希）、改动清单、同步方法；
- `src/vendor/README.md` —— 内联小包的逐文件来源；
- `lib/client.js` 文件头 —— 构建脚本写入的 `/*! … */` 声明。

## 已知限制

- 启动收敛是「每次页面加载一次」（模块级 `startupExpansionSeeded`）；单页内不会反复收敛。
- 「上次关闭的对话」取自 DSH 自带的启动恢复（主视图最后 retain 的会话）；如果启动时停在全局面板（如文件夹面板），会先全部折叠，等你打开某个对话时再展开它的链。
- 「展开其余 N 个…」的展开量是组件内 state，刷新后回到默认（这与内置水位线一致）。
- 拖拽工作区到列表最顶部时，如果第 1 个工作区被折叠，顶端落点指示不会出现；把目标工作区展开或点「展开其余」后可正常拖。
- 状态点上浮只在本插件的「工作区树」列表里生效；切到「在一个列表里」（flat）时用的是内置列表，状态点仍只画在会话行上。
- 置顶区块只在「按工作区 / 按工作区树」两种分组视图里出现；「单列表」视图沿用内置行为（置顶会话排在列表最前，不另起区块），避免同一个列表出现两套分区。
- 工作区置顶只在本机浏览器生效（localStorage），换设备/浏览器看不到；会话置顶是 Host 全局的，所有端一致。
- 运行中的转圈圈会随回合开始/结束变化；折叠工作区上的圈只在有活时出现，不累计子智能体数量。
- **「最近使用」排序只对已展开的分组有效**：折叠分组的 `sessions` 是空数组，`groupRecency()` 只看 `group.sessions`，所以折叠分组的 recency 一律 0、排序退化为列表顺序。旧 0.4.0 产物同样如此，本次源码重构**刻意保持一致**；要改成真正按 `updatedAt` 排，见 `UPSTREAM.md` 末节。
- `scripts/build-client.mjs`（旧的字符串锚点补丁）与 `vendor/client.pristine.js` 仍在，仅作对照/回退；新构建不读它们。确认新版稳定后可以删掉，并把 `lib/client.js.legacy` 一并归档。
