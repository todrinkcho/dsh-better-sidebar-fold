# vendored 上游小包（原样副本）

这里的文件是**逐字副本**，不要手改；它们只为本构建提供「上游自己也内联进产物」的那几个纯函数包。来源与固定版本见仓库根的 `UPSTREAM.md`。

| 路径 | 上游包与文件 |
| --- | --- |
| `dsh-util-values/index.ts` | `@deepseek-ai/dsh-util-values/src/index.ts` |
| `dsh-util-values/partial-json.ts` | `@deepseek-ai/dsh-util-values/src/partial-json.ts` |
| `dsh-util-workspace-path/index.ts` | `@deepseek-ai/dsh-util-workspace-path/src/index.ts` |
| `dsh-util-workspace-path/file-address.ts` | `@deepseek-ai/dsh-util-workspace-path/src/file-address.ts` |
| `default-workspace.ts` | `@deepseek-ai/dsh-api-workspace-controller/src/default-workspace.ts` |

所有副本取自 DSH 0.2.2-rc.5 安装包（`resources/app.asar`）；上游许可 MIT，全文见仓库根的 `vendor/LICENSE`。
