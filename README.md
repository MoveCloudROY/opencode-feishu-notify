# feishu-opencode-plugin

OpenCode ↔ Feishu 双向通知插件项目。将 OpenCode 任务事件（完成/中断/等待人工回复）通过 Bridge 服务转发给飞书用户，并支持人工在飞书中回复。

## 快速开始

**前置条件：**

- [Bun](https://bun.sh) 1.x
- Node.js 20+（运行 Bridge CLI 时使用）
- 飞书企业自建应用（参见 [Step 1](#step-1-配置-feishu)）

```bash
git clone <repo-url>
cd opencode-notify
bun install
```

## 使用流程

完整使用路径：配置飞书应用 → 安装并启动 Bridge → 安装和配置 Plugin → 验证链路。

### Step 1: 配置 Feishu

在飞书开放平台创建一个企业自建应用，并完成以下前置配置：

- 开启机器人能力，授权消息接收与卡片动作相关事件（`im.message.receive_v1`、`card.action.trigger`）
- 安全管理应用凭据与签名密钥（`BRIDGE_PLUGIN_SHARED_SECRET` 将用于插件与 Bridge 之间的 HMAC 鉴权）
- **配置卡片回调订阅方式为「长连接」**：进入开发者后台 → 目标应用 → 开发配置 → 事件与回调 → 回调配置页签，选择「使用长连接接收回调」，并在「已订阅的回调」中添加 `card.action.trigger`（卡片回传交互）。未配置此项，点击卡片按钮将显示错误码 200340。
- 提前规划长连接重连与幂等去重策略

> 详细配置步骤参见：[docs/getting-started.md](docs/getting-started.md)

### Step 2: 安装并启动 Bridge

构建并启动 `opencode-bridge`：

```bash
# 构建 Bridge CLI
bun run build:bridge

# 配置环境变量（推荐：复制 .env.example 并填入真实值）
cp .env.example .env
# 编辑 .env，填入 BRIDGE_PLUGIN_SHARED_SECRET 等必填项

# 启动（从源码运行，自动加载 .env）
bun run opencode-bridge -- start

# 可选：调试模式，实时打印每条入站回调原始 payload
bun run opencode-bridge -- start --debug-callbacks

# 可选：开启结构化日志的人类可读输出（debug 模式）
bun run opencode-bridge -- start --print-logs
bun run opencode-bridge -- start --debug-callbacks

# 查看帮助
bun run opencode-bridge -- --help
bun run opencode-bridge -- start --help
```

> 说明：仓库根目录提供了 `bun run opencode-bridge` 的 CLI 入口；首次运行前需要先执行 `bun run build:bridge` 生成 dist 产物。

Bridge 启动后默认监听：`http://127.0.0.1:4319/plugin-ingress`

当使用 `--debug-callbacks` 启动时，Bridge 会在 stdout 输出每条入站长连接 envelope 的事件类型与原始 payload（pretty JSON），用于排查飞书卡片按钮回调与其他入站事件。当使用 `--print-logs` 启动时，结构化 JSON 日志依然输出到 stderr，同时 pino-pretty 格式化的可读日志输出到 stdout，便于本地调试。

**Plugin 连接日志**：当 opencode 加载 feishu 插件时，插件会自动向 bridge 发送一次 `register_plugin` ping。使用 `--print-logs` 启动 bridge 后，opencode 启动加载插件即可在 bridge 终端立即看到 `plugin_connected` info 日志。此外，Bridge 还会接收来自插件的定期心跳（debug 级别）和会话事件通知（info 级别），这些日志在开启 `--print-logs` 时可见。

停止 Bridge：使用 Ctrl+C（SIGINT）或向进程发送 SIGTERM 信号。

**环境变量：**

| 变量名 | 是否必填 | 默认值 | 说明 |
|---|---|---|---|
| `BRIDGE_PLUGIN_SHARED_SECRET` | 必填 | — | HMAC 共享密钥，最少 16 字符 |
| `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS` | 可选 | `300` | 签名时间戳容忍窗口（秒） |
| `BRIDGE_SQLITE_PATH` | 可选 | `.data/feishu-bridge.sqlite` | SQLite 数据库文件路径 |
| `BRIDGE_BINDING_TTL_SECONDS` | 可选 | `86400` | 用户绑定记录有效期（秒） |
| `BRIDGE_LEDGER_TTL_SECONDS` | 可选 | `604800` | 投递账本记录有效期（秒） |
| `BRIDGE_FEISHU_APP_ID` | `start` 必填 | — | 飞书应用 App ID |
| `BRIDGE_FEISHU_APP_SECRET` | `start` 必填 | — | 飞书应用 App Secret |
| `BRIDGE_FEISHU_OPEN_ID` | 可选 | — | 飞书用户 open_id 默认值（send 类命令可省略 --open-id） |
| `LOG_LEVEL` | 可选 | `info` | 结构化日志级别：`trace`、`debug`、`info`、`warn`、`error` |

Bridge 还提供会话测试子命令，用于在离线场景下模拟测试（`send-session-start`、`send-session-status`、`send-session-card`、`simulate-session-reply`、`simulate-session-authorization`）。其中 `send-session-card` 支持 `--kind authorization`（授权卡片）、`--kind single_selection`（单选卡片）和 `--kind multi_selection`（多选卡片）三种模式。选择类卡片通过 `--option label:name:description[:recommended]`（可重复）定义选项，加 `--wait` 可阻塞等待用户在飞书卡片上提交结果（30 秒超时），加 `--output json` 可获得结构化 JSON 输出。详见 [Bridge CLI 文档](docs/features/bridge-cli.md)。

### Step 3: 安装和配置 Plugin

当前阶段推荐使用本地源码方式加载插件：

1. **创建插件 Shim**：在 OpenCode 项目根目录创建 `.opencode/plugins/feishu-opencode-plugin.ts`，并导出插件入口：
   ```typescript
   export { plugin } from "/path/to/opencode-notify/packages/opencode-feishu-plugin/src/index.js";
   ```
   OpenCode 运行时会自动加载 `.opencode/plugins/` 目录下所有导出的函数。由于 `packages/opencode-feishu-plugin` 的根入口仅导出 `plugin` 函数，这确保了运行时环境的纯净。
2. **配置插件参数**：插件通过**环境变量**读取 Bridge 连接信息，无需修改 `opencode.json`。在运行 opencode 的 shell 中设置以下环境变量（或写入项目 `.env` 文件后 `source` 加载）：
   ```bash
   export BRIDGE_PLUGIN_SHARED_SECRET="your-secret-min-16-chars"
   # 可选：如 Bridge 监听非默认地址，设置以下变量（默认为 http://127.0.0.1:4319/plugin-ingress）
   # export BRIDGE_INGRESS_URL="http://127.0.0.1:4319/plugin-ingress"
   # 可选：飞书用户 open_id，用于会话事件投递目标
   # export BRIDGE_FEISHU_OPEN_ID="ou_xxxx"
   ```
   插件启动时会先读取环境变量，`BRIDGE_PLUGIN_SHARED_SECRET` 是唯一必填项。
3. **V1 运行范围**：当前版本已实现完整的插件钩子结构。插件注册了 `feishu.awaitHumanReply` 工具、`event` 钩子以及 `tool.execute.after` 钩子。通过监听 `session.idle` 和 `session.error` 事件，插件能够自动将任务完成（`task.completed`）或中断（`task.interrupted`）状态投递至 Bridge，并触发飞书通知。此外，插件还包含心跳机制以维持连接状态。会话交互场景中可通过 `permission.ask`、`feishu.awaitSelection` 与 `session_event` 协议协同，推荐在插件配置中显式传入 `feishuOpenId`（未传时回退 `BRIDGE_FEISHU_OPEN_ID`）。

### Step 4: 验证链路

使用项目内置测试套件验证完整链路：

```bash
# 运行所有测试（含 harness 离线端到端验证）
bun run test

# 验证文档契约
bun run docs:check
```

测试 harness 在无需真实飞书连接的情况下，完整模拟 OpenCode 生命周期事件与飞书入站事件，验证签名鉴权、SQLite 持久化、回复解析等核心流程。

## 开发与测试

```bash
bun install           # 安装依赖
bun run typecheck     # 类型检查
bun run test          # 运行测试（含 harness 离线验证）
bun run docs:check    # 文档契约检查
bun run build:bridge  # 构建 Bridge CLI（输出至 dist/）
```

**仓库结构：**

| 目录 | 说明 |
|---|---|
| `packages/shared` | v1 领域契约与映射工具 |
| `packages/opencode-feishu-plugin` | OpenCode 插件 |
| `packages/feishu-bridge` | Bridge 服务（CLI、SQLite、ingress 鉴权） |
| `tests/harness` | OpenCode↔Bridge、Feishu↔Bridge 离线端到端模拟 |
| `tests/workspace` | Workspace 级 smoke 测试 |
| `tests/docs` | 文档契约检查 |

## 文档索引

- [完整文档索引](docs/index.md)
- [快速入门指南](docs/getting-started.md)
- [核心概念](docs/core-concepts.md)
- [架构说明](docs/architecture.md)
- [功能说明](docs/features/overview.md)
- [接口参考](docs/apis/overview.md)
