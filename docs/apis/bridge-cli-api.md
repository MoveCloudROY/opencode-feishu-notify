# Bridge CLI API

本页描述 `opencode-bridge` CLI 的完整命令规格与环境变量契约。

## 命令

### `opencode-bridge start`

启动 Bridge 服务。

**语法：**
```
bun run opencode-bridge -- start
```

**行为：**
1. 从环境变量加载并验证配置（缺失必填项或格式错误时输出错误并以退出码 `1` 退出）
2. 初始化 SQLite 存储，执行 schema migration
3. 启动长连接运行时（飞书 SDK 连接）
4. 启动 Node HTTP 服务，监听 `127.0.0.1:4319`
5. 输出 `Bridge running at http://127.0.0.1:4319/plugin-ingress`
6. 保持运行，直到收到 SIGINT 或 SIGTERM

**退出码：**
- `0`：收到停止信号后优雅退出
- `1`：配置验证失败或启动错误

### 帮助选项 `--help`

打印使用说明并退出（退出码 `0`）。

```
bun run opencode-bridge -- --help
bun run opencode-bridge -- start --help
```

输出示例：
```
Usage: opencode-bridge <command> [options]

Commands:
  start    Start the bridge server

Options:
  --help   Show this help message

Config (environment variables):
  BRIDGE_PLUGIN_SHARED_SECRET           Required. Minimum 16 characters.
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS  Optional. Default: 300
  BRIDGE_SQLITE_PATH                    Optional. Default: .data/feishu-bridge.sqlite
  BRIDGE_BINDING_TTL_SECONDS            Optional. Default: 86400
  BRIDGE_LEDGER_TTL_SECONDS             Optional. Default: 604800

Default listen address: http://127.0.0.1:4319/plugin-ingress
```

## 停止 Bridge

**不存在** `stop` 子命令。停止方式：

| 方式 | 信号 | 场景 |
|---|---|---|
| `Ctrl+C` | SIGINT | 前台运行 |
| `kill <pid>` | SIGTERM | 后台运行 |

收到 SIGINT/SIGTERM 后，Bridge 执行优雅停止：停止 HTTP 服务 → 停止长连接运行时 → 关闭 SQLite 连接。

## 环境变量

| 变量名 | 是否必填 | 默认值 | 类型 | 约束 |
|---|---|---|---|---|
| `BRIDGE_PLUGIN_SHARED_SECRET` | **必填** | — | string | 最少 16 字符 |
| `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS` | 可选 | `300` | 正整数 | 秒，字符串形式传入 |
| `BRIDGE_SQLITE_PATH` | 可选 | `.data/feishu-bridge.sqlite` | string | 非空字符串 |
| `BRIDGE_BINDING_TTL_SECONDS` | 可选 | `86400` | 正整数 | 秒，字符串形式传入 |
| `BRIDGE_LEDGER_TTL_SECONDS` | 可选 | `604800` | 正整数 | 秒，字符串形式传入 |

所有环境变量通过 Zod schema（`packages/feishu-bridge/src/config/schema.ts`）在 `opencode-bridge start` 启动时验证。验证失败时，CLI 将错误信息输出至 stderr 并以退出码 `1` 退出。

## 默认监听地址

```
http://127.0.0.1:4319/plugin-ingress
```

当前版本不支持通过环境变量覆盖监听地址（host 和 port 硬编码）。

## 构建产物

`bun run build:bridge` 输出：

- 目录：`packages/feishu-bridge/dist/`
- 产物类型：Node 20+ 可执行 CJS bundle
- 入口：`bin: opencode-bridge`（package.json 中声明）

## 实现位置

- CLI 入口：`packages/feishu-bridge/src/cli/opencode-bridge.ts`
- 配置 schema：`packages/feishu-bridge/src/config/schema.ts`
