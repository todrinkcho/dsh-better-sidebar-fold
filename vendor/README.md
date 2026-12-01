# vendor 说明

`client.pristine.js` 不是本插件写的代码，是上游的构建产物（本地保留的旧回滚/对照副本，已加入 `.gitignore`，不随仓库发布）：

| 项 | 值 |
|---|---|
| 包名 | `@deepseek-ai/dsh-client-ui-workspace` |
| 版本 | 0.2.2-rc.5 |
| 上游仓库 | https://github.com/deepseek-ai/deepseek-harness |
| 源码目录 | `packages/client/ui-workspace`（`src/` 可直接取） |
| 许可 | MIT，Copyright (c) 2026 DeepSeek，全文见同目录 `LICENSE` |
| 抓取方式 | 从 DSH 安装包 `resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace/lib/client.js` 原样复制 |

## 我们改了什么

`scripts/build-client.mjs` 在复制品上只做这些事，全部有锚点断言：

1. 浏览器模块 id 改为本包名；
2. `SESSION_WATERMARK_BASE` 5 → 3；
3. 新增 `WORKSPACE_WATERMARK_BASE = 3`（根层工作区显示上限 + 「展开其余」行）；
4. 展开父工作区时，子工作区同样只显示 3 个；
5. 两级折叠的 8 种语言文案；
6. 状态点（黄/绿/转圈）上浮到最近可见行。

## 再分发要求

MIT 只要求一件事：**分发时保留版权声明与许可全文**。所以：

- 本目录的 `LICENSE` 必须随包发布（已加入 `package.json` 的 `files`）；
- `lib/client.js` 是修改后的副本，生成时会在文件头写入同样内容的注释（见 `scripts/build-client.mjs` 的 banner）；
- README 的「上游许可」一节指向这里。
