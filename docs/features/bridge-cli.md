# Bridge CLI

## 功能概述

`opencode-bridge` 是 `packages/feishu-bridge` 提供的可安装 CLI 工具，用于以独立进程运行 Bridge 服务。

## 安装与构建

```bash
# 从源码构建（推荐开发阶段使用）
bun run build:bridge
# 输出：packages/feishu-bridge/dist/

# 构建后可直接运行（需 Node 20+）
bun run opencode-bridge -- --help
```

构建由 `tsup` 完成，产物为 Node 20+ 可执行的 CJS bundle，入口为 `bin: opencode-bridge`。

## 命令

### `opencode-bridge start`

启动 Bridge 服务。

**可选参数：**
- `--debug-callbacks` — 实时打印每条长连接入站 envelope 的原始 payload（只观察，不写入额外状态）
- `--print-logs` — 在 stderr 输出结构化 JSON 日志的同时，将人类可读格式日志输出到 stdout（用于本地开发调试）
- `--debug-callbacks` — 实时打印每条长连接入站 envelope 的原始 payload（只观察，不写入额外状态）

```bash
# 最小启动命令
export BRIDGE_PLUGIN_SHARED_SECRET=your-secret-min-16-chars
export BRIDGE_FEISHU_APP_ID=cli_xxx
export BRIDGE_FEISHU_APP_SECRET=xxx
bun run opencode-bridge -- start

# 调试回调原始入站事件
bun run opencode-bridge -- start --debug-callbacks

# 开启结构化日志的人类可读输出（debug 模式）
bun run opencode-bridge -- start --print-logs
```

启动成功后输出：

```
Bridge running at http://127.0.0.1:4319/plugin-ingress
```
Bridge running at http://127.0.0.1:4319/plugin-ingress
```

### `opencode-bridge send-session-start`

向飞书发送会话开始通知。需要飞书凭据环境变量（与 `start` 相同）。

**必填参数：**
- `--session-id <id>` — 测试会话 ID

**可选参数：**
- `--open-id <id>` — 飞书用户 open_id（可通过 `BRIDGE_FEISHU_OPEN_ID` 环境变量省略）
- `--task-id <id>` — 关联的任务 ID

```bash
opencode-bridge send-session-start \
  --session-id sess-001 \
  --open-id ou_xxx \
  --task-id task-123
```

### `opencode-bridge send-session-status`

向飞书发送会话状态更新。需要飞书凭据环境变量（与 `start` 相同）。

**必填参数：**
- `--session-id <id>` — 测试会话 ID
- `--status <status>` — 状态值：`completed`、`success`、`interrupted`、`awaiting_reply`、`awaiting_authorization`

**可选参数：**
- `--open-id <id>` — 飞书用户 open_id（可通过 `BRIDGE_FEISHU_OPEN_ID` 环境变量省略）
```bash
opencode-bridge send-session-status \
  --session-id sess-001 \
  --open-id ou_xxx \
  --status completed
```

### `opencode-bridge send-session-card`

向飞书发送会话作用域的卡片。需要飞书凭据环境变量（与 `start` 相同）。

支持三种卡片类型（`--kind`）：

---

#### `--kind authorization`（授权卡片）

**必填参数：**
- `--session-id <id>` — 测试会话 ID
- `--required-operation <text>` — 需要用户执行的操作描述文本

**可选参数：**
- `--open-id <id>` — 飞书用户 open_id（覆盖 `BRIDGE_FEISHU_OPEN_ID` 环境变量）
- `--task-id <id>` — 关联的任务 ID
- `--wait` — 发送卡片后启动飞书长连接并阻塞等待授权结果（最多 30 秒）

```bash
opencode-bridge send-session-card \
  --kind authorization \
  --session-id sess-001 \
  --required-operation "approve production deployment" \
  --open-id ou_xxx \
  --task-id task-123

# 发送后等待用户点击卡片按钮（approve / reject）
opencode-bridge send-session-card \
  --kind authorization \
  --session-id sess-001 \
  --required-operation "approve production deployment" \
  --open-id ou_xxx \
  --wait
```

当使用 `--wait` 时：

- 成功收到匹配 `session-id` 的授权回调后输出：
  `Authorization result for session <id>: <approve|reject>`
- 30 秒内未收到匹配回调时输出错误：
  `Timed out waiting for authorization decision for session <id>`，并以退出码 `1` 退出

> **⚠️ 前置配置（避免错误码 200340）：** 使用 `--wait` 或运行 `start` 时，飞书侧按钮回调通过长连接传递。
> 必须在飞书开发者后台完成以下配置，否则用户点击卡片按钮时会显示 "出错了，请稍后重试 code:200340"：
> 1. 进入 **开发配置 → 事件与回调 → 回调配置** 页签
> 2. 订阅方式选择 **「使用长连接接收回调」**（而非填写回调 URL）
> 3. 在「已订阅的回调」中添加 **`card.action.trigger`（卡片回传交互）**
> 4. 保存并发布最新应用版本使配置生效

> **卡片按钮 action 映射：** 授权卡片的按钮回调值为 `accept_once`（本次接受）、`accept_always`（永久接受）、`reject`（拒绝）。
> `--wait` 会将 `accept_once` 和 `accept_always` 均映射为 `approve` 输出。

---

#### `--kind single_selection`（单选卡片）

向飞书发送带有命名选项的单选卡片，用户点击一个选项后 CLI 返回结果。每张卡片还包含一个自定义文本输入框，用户可提交自定义方案。

**必填参数：**
- `--session-id <id>` — 测试会话 ID
- `--title <text>` — 卡片标题
- `--prompt <text>` — 卡片副标题（提示文本）
- `--option <label>:<name>:<description>[:<recommended>]` — 选项（可重复，至少一个）

**可选参数：**
- `--open-id <id>` — 飞书用户 open_id（覆盖 `BRIDGE_FEISHU_OPEN_ID` 环境变量）
- `--task-id <id>` — 关联的任务 ID
- `--wait` — 发送卡片后阻塞等待用户提交选择（最多 30 秒）
- `--output json` — 以 JSON 格式输出结果（仅与 `--wait` 一起使用）

**选项格式：**
- `label` — 短标识符，如 `A`、`B`、`C`
- `name` — 方案名称，如 `基础规划方案`
- `description` — 方案描述，如 `适合入门级项目`
- `recommended`（可选）— 非空值时标记为推荐选项（按钮显示为高亮样式）

```bash
opencode-bridge send-session-card \
  --kind single_selection \
  --session-id sess-001 \
  --title "选择规划方案" \
  --prompt "请选择适合的规划方案" \
  --option "A:基础规划方案:适合入门级项目:recommended" \
  --option "B:进阶规划方案:适合中等复杂度项目" \
  --option "C:高级规划方案:适合大型复杂项目" \
  --open-id ou_xxx \
  --wait
```

当使用 `--wait` 时（默认文本输出）：
```
Selection result for session sess-001: A（基础规划方案）
```

当使用 `--wait --output json` 时：
```json
{"sessionId":"sess-001","selections":[{"label":"A","name":"基础规划方案","description":"适合入门级项目"}]}
```

用户提交自定义文案时（`label=custom`）：
```json
{"sessionId":"sess-001","selections":[{"label":"custom","name":"custom","description":"用户输入的内容"}]}
```

---

#### `--kind multi_selection`（多选卡片）

与 `single_selection` 相同，但用户可点击多个选项，再点击「确认提交」按钮后 CLI 才返回结果。

**必填参数与可选参数同 `single_selection`。**

```bash
opencode-bridge send-session-card \
  --kind multi_selection \
  --session-id sess-001 \
  --title "选择规划方案" \
  --prompt "可多选，选完后点击确认提交" \
  --option "A:基础规划方案:适合入门级项目" \
  --option "B:进阶规划方案:适合中等复杂度项目" \
  --open-id ou_xxx \
  --wait
```

当使用 `--wait` 且用户选择 A 和 B 后确认时：
```
Selection result for session sess-001: A（基础规划方案）,B（进阶规划方案）
```
### `opencode-bridge simulate-session-reply`

离线模拟入站飞书回复，直接写入 SQLite，无需真实飞书连接。

**必填参数：**
- `--session-id <id>` — 已存在的测试会话 ID
- `--reply-text <text>` — 模拟回复文本

```bash
opencode-bridge simulate-session-reply \
  --session-id sess-001 \
  --reply-text "approved"
```

### `opencode-bridge simulate-session-authorization`

离线模拟授权决策，直接写入 SQLite，无需真实飞书连接。

**必填参数：**
- `--session-id <id>` — 已存在的测试会话 ID
- `--decision <decision>` — 决策值：`approve` 或 `reject`

```bash
opencode-bridge simulate-session-authorization \
  --session-id sess-001 \
  --decision approve
```

### `opencode-bridge --help` / `opencode-bridge start --help`

打印使用说明，包括命令列表与环境变量配置。

```
Usage: opencode-bridge <command> [options]

Commands:
  start                           Start the bridge server (optional: --debug-callbacks)
  send-session-start              Send a session start notification to Feishu
  send-session-status             Send a session status update to Feishu
  send-session-card               Send a session-scoped card (--kind authorization|single_selection|multi_selection)
  simulate-session-reply          Simulate an inbound reply for a test session (offline)
  simulate-session-authorization  Simulate an authorization decision for a test session (offline)

Options:
  --help               Show this help message
  --debug-callbacks    Print raw inbound long-connection envelopes to stdout (start only)
  --title              Card title (selection cards only)
  --prompt             Card prompt text (selection cards only)
  --option             Option in format label:name:description[:recommended] (repeatable, selection cards only)
  --output             Output format: json (selection cards with --wait only)

Config (environment variables):
  BRIDGE_PLUGIN_SHARED_SECRET           Required. Minimum 16 characters.
  BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS  Optional. Default: 300
  BRIDGE_SQLITE_PATH                    Optional. Default: .data/feishu-bridge.sqlite
  BRIDGE_BINDING_TTL_SECONDS            Optional. Default: 86400
  BRIDGE_LEDGER_TTL_SECONDS             Optional. Default: 604800
  BRIDGE_FEISHU_APP_ID                  Required for start. Feishu app ID.
  BRIDGE_FEISHU_APP_SECRET              Required for start. Feishu app secret.
  BRIDGE_FEISHU_OPEN_ID                 Optional. Default open-id for send commands.

Default listen address: http://127.0.0.1:4319/plugin-ingress
```

> 在源码仓库中运行时，对应命令分别为：
> - `bun run opencode-bridge -- --help`
> - `bun run opencode-bridge -- start --help`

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
| `BRIDGE_FEISHU_APP_ID` | `start` / send 命令必填 | — | 飞书应用 App ID |
| `BRIDGE_FEISHU_APP_SECRET` | `start` / send 命令必填 | — | 飞书应用 App Secret |
| `BRIDGE_FEISHU_OPEN_ID` | 可选 | — | 默认 open-id，send 类命令可省略 `--open-id` |

配置通过 Zod schema（`packages/feishu-bridge/src/config/schema.ts`）在启动时验证。验证失败时，CLI 输出错误信息并以退出码 `1` 退出。

> **注意：** `simulate-session-reply` 和 `simulate-session-authorization` 不需要飞书凭据，可完全离线运行。

在源码仓库中运行时，可以通过 `bun run opencode-bridge -- ...` 自动加载根目录下的 `.env` 文件。这是因为 `scripts/opencode-bridge-cli.mjs` 包装器会自动注入 `--env-file` 参数。直接运行构建后的二进制文件或通过 `node` 运行则不会自动加载 `.env`。

## 启动流程

`opencode-bridge start` 执行以下步骤：

1. 从环境变量加载并验证配置（包括飞书凭据）
2. 初始化 SQLite 存储驱动与仓储层
3. 创建 Plugin Ingress 处理器、Node HTTP host、`FeishuLongConnectionRuntime`
4. 调用 `BridgeApp.start()`：执行 SQLite migration → 启动长连接运行时 → 启动 HTTP 服务
5. 注册 SIGINT/SIGTERM 信号处理器
6. 输出监听地址并保持运行

## 结构化日志

Bridge 向 stderr 输出结构化 JSON 日志，覆盖所有关键交互点：

- Plugin 连接：插件加载时发送 `register_plugin` ping，bridge 记录 `plugin_connected` 事件（op: `register_plugin`，event: `plugin_connected`）
- Plugin 每个操作（`upsert_binding`、`record_inbound_event`、`poll_resolved_reply` 等）
- 飞书 WebSocket 连接、断开与入站帧
- 出站消息投递成功与失败
- 回复解析接受与拒绝决策

**日志级别控制：**

```bash
LOG_LEVEL=debug bun run opencode-bridge -- start
```

有效级别：`trace`、`debug`、`info`（默认）、`warn`、`error`

**本地开发时开启人类可读输出：**

```bash
bun run opencode-bridge -- start --print-logs
```

当 `--print-logs` 生效时，JSON 日志依然输出到 stderr，pino-pretty 格式化输出到 stdout。

**日志格式示例：**

```json
{"level":30,"time":1711450000000,"traceId":"req-abc123","op":"upsert_binding","event":"plugin_request_received","requestId":"req-abc123","msg":"plugin ingress: upsert_binding"}
```

常见字段与事件：

**关键 log 事件一览：**

| 事件（event） | 级别 | 触发时机 |
|---|---|---|
| `plugin_connected` | info | plugin 加载时发送 `register_plugin` ping —— opencode 启动即可见 |
| `plugin_request_received` | info | bridge 收到任意 plugin ingress 操作 |
| `timestamp_out_of_window` | warn | 请求签名时间戳超出容忍窗口 |
| `invalid_signature` | warn | HMAC 签名校验失败 |
| `schema_validation_failed` | warn | 请求 payload schema 不合法 |
| `poll_reply_result` | debug | poll_resolved_reply 返回结果 |
## 实现位置

- CLI 入口：`packages/feishu-bridge/src/cli/opencode-bridge.ts`
- 应用组合根：`packages/feishu-bridge/src/app/bridge-app.ts`
- 配置 schema：`packages/feishu-bridge/src/config/schema.ts`
- 飞书长连接运行时：`packages/feishu-bridge/src/runtime/long-connection/feishu-runtime.ts`
- 飞书 HTTP 传输：`packages/feishu-bridge/src/feishu/http-transport.ts`

## 约束

- 当前版本不支持通过环境变量覆盖 HTTP 监听地址（host/port 硬编码为 `127.0.0.1:4319`）
- 仅支持单进程运行；无集群/多实例支持
- `start` 命令在飞书凭据缺失时以退出码 `1` 退出，不会以 in-memory 模式降级启动
