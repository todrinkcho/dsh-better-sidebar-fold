# 上游来源与同步（UPSTREAM）

本包的浏览器半边是 `@deepseek-ai/dsh-client-ui-workspace` 的**源码 fork**（MIT）。`src/client/` 与 `src/vendor/` 里是上游源码的逐字副本 + 本插件改动；`lib/client.js` 由 `scripts/build.mjs` 生成，不手改。

## 来源固定

| 项 | 值 |
| --- | --- |
| 上游包 | `@deepseek-ai/dsh-client-ui-workspace` |
| 版本 | `0.2.2-rc.5`（与本机 DSH 安装一致） |
| 仓库 | <https://github.com/deepseek-ai/deepseek-harness>，目录 `packages/client/ui-workspace` |
| tag | `dsh-v0.2.2-rc.5` |
| commit | `9c2670d3bce5275e0d1610272958121af87787bb` |
| 取源方式 | 桌面版安装包 `resources/app.asar` → `dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace/src/**`（脚本：`项目文件夹插件/_probe/asar-read.mjs extract`） |
| 许可 | MIT · Copyright (c) 2026 DeepSeek；全文见 `vendor/LICENSE` |

**逐字校验（2026-11-25）**：从 GitHub 该 commit 取回 `src/client/rows/WorkspaceBrowser.tsx`、`src/client/rows/Rows.tsx`，与 asar 里取出的同名文件 SHA256 完全一致：

- `WorkspaceBrowser.tsx` → `F619EF0684F57551E8B31C19C7B32A3EC239ADCDE19105F2103FF8D6DD12D003`
- `Rows.tsx` → `49DA9E1AC08F2FFE9B99DB60AF14D0AD49B0566ED9F4E7D7933F7E9234DC03B3`

即：安装包里的源码 = 该 tag 的源码，UPSTREAM 的 pin 不是猜的。

## 内联的上游小包（`src/vendor/`）

上游自己的构建会把下列**纯函数**包内联进产物（它们不在客户端模块表里），本构建同样内联，副本取自同一版本的 asar：

| 目录 | 上游包 | 说明 |
| --- | --- | --- |
| `src/vendor/dsh-util-values/` | `@deepseek-ai/dsh-util-values` | `index.ts` + `partial-json.ts`（原样，`assertNever` 用） |
| `src/vendor/dsh-util-workspace-path/` | `@deepseek-ai/dsh-util-workspace-path` | `index.ts` + `file-address.ts`（原样） |
| `src/vendor/default-workspace.ts` | `@deepseek-ai/dsh-api-workspace-controller/default-workspace` | `workspaceDisplayTitle` |

`scripts/build.mjs` 的 `INLINE` 表把这三个裸 specifier 指到本地副本；除此之外任何 `@deepseek-ai/*` import 都必须落在 `EXTERNAL`（= 客户端模块表里的 5 个 id），否则**构建失败**——这是「运行期 require 缺失 → 白屏」的构建期拦截。

## 本插件对上游源码的改动清单

改动全部落在 `src/client/`，共 6 组（对应旧 `scripts/build-client.mjs` 的字符串补丁 1–6）：

1. **常量**（`rows/WorkspaceBrowser.tsx`）
   `SESSION_WATERMARK_BASE` 5 → 3；新增 `WORKSPACE_WATERMARK_BASE = 3`。
2. **启动收敛**（`rows/WorkspaceBrowser.tsx`）
   删掉上游「当前分组没有显式记录就展开」的 `useEffect`；默认展开语义改为「只有当前会话所在分组及其祖先展开」；新增模块级 `startupExpansionSeeded` + 两个 `useLayoutEffect`：每次页面加载把持久化展开状态收敛成「只展开上次会话那条链」，之后导航换会话时会展开新链。
3. **根层工作区上限 + 上浮状态点**（`rows/WorkspaceBrowser.tsx`，插在 `rootGroups` 之后）
   只渲染最近 3 个根工作区（含「未归属」与当前链的根），其余进「展开其余 N 个工作区」行；点（黄 > 绿 > 圈）上浮到最近可见行，根全折叠时挂到 overflow 行。
4. **子层工作区上限**（`rows/WorkspaceBrowser.tsx` 的 `renderGroup`）
   展开的父工作区只渲染最近 3 个子工作区 + 子层 overflow 行；`shownWorkspaceChildren()` 与上浮计算共用同一份可见集合。
5. **工作区行画点**（`rows/Rows.tsx`）
   `ProjectRowItemProps` 增加 `dot?: StateDotState`；`ProjectRow` 在标题后渲染 `StateDot`（`aria-label`/`title` 走 locale）。
6. **8 语言文案**（`client/locales.ts`）
   每个字典新增 `workspaces.expand` / `workspaces.collapse` / `workspaces.attention`。

7. **全局置顶会话区块**（`tree.ts`、`rows/WorkspaceBrowser.tsx`、`rows/Rows.tsx`、`rows/WorkspaceBrowser.module.css`）
   新增 `derivePinnedSessions()`：把 Host 的 `pinnedSessionIds`（最近置顶在前）投影成一组 `SessionNode`，带所属工作区标签（`SessionNode.workspaceLabel`）。
   `groupByWorkspace()` 把置顶且未归档的会话从各分组中剔除，`SessionTree` 在 `AnimatedRows` 最前面渲染「置顶」标题行 + 这些会话行，因此置顶行只出现一次，且不受分组折叠 / 子工作区上限影响。
   置顶行不参与拖拽；`renderedSessionIds` 预先包含置顶行，避免折叠状态点重复上浮。置顶行在会话搜索定位（`revealSessionId`）时直接滚动到该行，不再为了它展开隐藏分组。
8. **置顶工作区**（`stores.ts`、`rows/WorkspaceBrowser.tsx`、`rows/Rows.tsx`、`client/index.ts`）
   视图 store 新增可选字段 `pinnedWorkspaceIds`（同一 `dsh.workspace.view.v5` 持久化，旧快照缺省为空）与 `pinWorkspace` / `unpinWorkspace` 动作；`retainAccountKeys` 会剔除已删除工作区的置顶项。
   浏览器根把置顶工作区传给 `SessionTree`：树模式下置顶的**子工作区**被提升到根层（`parents` 映射里把它的 parent 置空），根层排序把置顶项按置顶顺序排在最前，并让它们跳过根层「只露 3 个」的折叠；非树模式同样把置顶工作区排到最前。
   工作区行悬停多一个 📌 按钮、取消置顶时是实心图标；`client/index.ts` 另外向 `contextMenus` 注册 `workspace.pin` 菜单项（order 200，介于重命名和删除之间），观察视图 store 实例以便菜单打开期间状态刷新。

`src/client/stores.ts` 的 `WorkspaceViewState` 因此多了可选字段；`dsh.workspace.view.v5` 的键名不变，旧数据可平滑读取。

另外两处**仅为测试可见性**的改动（不影响产物行为）：

- `tree.ts` 的 `mainSessionId` / `sessionVisible` / `visiblePendingKind` / `sessionNode` 加 `export`；
- `rows/WorkspaceBrowser.tsx` 的 `SessionTree` / `watermarkRows`、`rows/Rows.tsx` 的 `ProjectRow` 加 `export`，供 `scripts/test-hidden-dots.mjs` 通过 `--test-out` 的测试入口直接调用。

`src/index.ts` 是上游的 Node 半边（空 `apply`），本包不构建它；`lib/index.js` 是本包自己的等价实现。

## 同步到新版本上游（升级 DSH 之后）

1. 用 `_probe/asar-read.mjs` 从新安装包取出 `dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace`（`src/`、`package.json`）和三个内联包的同名文件；
2. 覆盖 `src/client/`、`src/vendor/`，对照本文件的改动清单**重做 6 组改动**（上游若动了这几处，`git diff` 或逐条对照会立刻暴露）；
3. 更新本文件的版本 / tag / commit / 哈希；
4. `node scripts/build.mjs --test-out <临时目录>/client.test.js` 确认构建与断言通过；
5. `node scripts/test-hidden-dots.mjs` —— 48 条断言，含「与旧产物逐个 fixture 对比渲染树」与置顶区块/工作区置顶的行为断言；
6. 只有这些都过了，才 `node scripts/deploy.mjs`（备份 + 落盘），然后重启 DSH。

## 已知语义（不是 bug，但与直觉不同）

- **「最近使用」的排序只对已展开的分组有效**：`deriveGroups` 给折叠分组的 `sessions` 是空数组，旧补丁的 `groupRecency()` 又只看 `group.sessions`，于是折叠分组的 recency 一律 0，`sort` 退化为保持列表顺序。旧产物（0.4.0）也是同一行为，本次重构**刻意保持一致**，没有顺手改。要改成真正按 `updatedAt` 排序，得从这个函数入手，并同步更新 fixture。
- **置顶会话不再留在原分组**：`derivePinnedSessions` 在上方单独成区块，`groupByWorkspace` 会把置顶会话从分组的 `sessions` 里剔除；因此置顶行的拖拽、组内顺序、`sessions.count` 都以「不在组里」为准。取消置顶后才回到组的顺序里。
- **工作区置顶是本机弱势数据**：只存在 `dsh.workspace.view.v5` localStorage，不入 Host、不跨设备；删除工作区后由 `retainAccountKeys` 清理，不会被复用 id 复活。
