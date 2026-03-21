# Bridge CLI

## 功能概述

`opencode-bridge` 是 `packages/feishu-bridge` 提供的可安装 CLI 工具，用于以独立进程运行 Bridge 服务。

## 安装与构建

```bash
# 从源码构建（推荐开发阶段使用）
bun run build:bridge
# 输出：packages/feishu-bridge/dist/

# 构建后可直接运行（需 Node 20+）
./packages/feishu-bridge/dist/opencode-bridge --help
```

构建由 `tsup` 完成，产物为 Node 20+ 可执行的 CJS bundle，入口为 `bin: opencode-bridge`。

## 命令

### `opencode-bridge start`

启动 Bridge 服务。

```bash
# 最小启动命令
export BRIDGE_PLUGIN_SHARED_SECRET=your-secret-min-16-chars
opencode-bridge start
```

启动成功后输出：

```
Bridge running at http://127.0.0.1:4319/plugin-ingress
```

### `opencode-bridge --help` / `opencode-bridge start --help`

打印使用说明，包括命令列表与环境变量配置。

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

Bridge **没有** `stop` 子命令。停止方式：

- 前台运行时：按 `Ctrl+C`（发送 SIGINT）
- 后台运行时：向进程发送 SIGTERM

两种信号均会触发优雅停止：先停止 HTTP 服务，再停止长连接运行时，最后关闭 SQLite 连接。

## 环境变量

| 变量名 | 是否必填 | 默认值 | 约束 |
|---|---|---|---|
| `BRIDGE_PLUGIN_SHARED_SECRET` | **必填** | — | 最少 16 字符 |
| `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS` | 可选 | `300` | 正整数（秒） |
| `BRIDGE_SQLITE_PATH` | 可选 | `.data/feishu-bridge.sqlite` | 非空字符串 |
| `BRIDGE_BINDING_TTL_SECONDS` | 可选 | `86400` | 正整数（秒） |
| `BRIDGE_LEDGER_TTL_SECONDS` | 可选 | `604800` | 正整数（秒） |

配置通过 Zod schema（`packages/feishu-bridge/src/config/schema.ts`）在启动时验证。验证失败时，CLI 输出错误信息并以退出码 `1` 退出。

## 启动流程

`opencode-bridge start` 执行以下步骤：

1. 从环境变量加载并验证配置
2. 初始化 SQLite 存储驱动与仓储层
3. 创建 Plugin Ingress 处理器、Node HTTP host、长连接运行时
4. 调用 `BridgeApp.start()`：执行 SQLite migration → 启动长连接运行时 → 启动 HTTP 服务
5. 注册 SIGINT/SIGTERM 信号处理器
6. 输出监听地址并保持运行

## 实现位置

- CLI 入口：`packages/feishu-bridge/src/cli/opencode-bridge.ts`
- 应用组合根：`packages/feishu-bridge/src/app/bridge-app.ts`
- 配置 schema：`packages/feishu-bridge/src/config/schema.ts`

## 约束

- 当前版本不支持通过环境变量覆盖 HTTP 监听地址（host/port 硬编码为 `127.0.0.1:4319`）
- 仅支持单进程运行；无集群/多实例支持
