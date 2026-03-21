# feishu-opencode-plugin

OpenCode ↔ Feishu 双向通知插件项目（Bun workspace）。

## 当前实现边界

已实现（可用于开发与验证）：

- Bun + TypeScript monorepo（workspace）
- 共享领域契约（domain events / inbound guardrails）
- Bridge 基础层：配置校验、SQLite 仓储（Node/Bun 双适配）、签名 ingress
- Bridge 持久化：reply-resolution 状态持久化（SQLite，重启后可恢复）
- Bridge 应用层：BridgeApp 组合根（start/stop 生命周期、HTTP host、长连接运行时接入）
- 可安装 CLI：`opencode-bridge start` 命令（完整实现，支持 start/stop、配置校验、信号处理）
- 插件侧 localhost 默认连接（`http://127.0.0.1:4319/plugin-ingress`，可覆盖）
- 离线 harness：可模拟 OpenCode 生命周期事件与 Feishu 入站事件

当前未包含（生产运行层面）：

- 端到端安装验证（pack:bridge:smoke 完整流程、harness 集成）
- 完整生产部署编排（运维自动化）

## Bridge CLI 构建

`opencode-bridge start` 已完整实现，可通过以下方式使用：

```bash
# 构建 CLI 包
bun run build:bridge

# 启动 bridge
BRIDGE_PLUGIN_SHARED_SECRET=<secret> opencode-bridge start

# 查看帮助
opencode-bridge --help
opencode-bridge start --help
```

默认监听地址：`http://127.0.0.1:4319/plugin-ingress`（可通过 `BRIDGE_HTTP_HOST` / `BRIDGE_HTTP_PORT` 覆盖）

插件侧默认连接本地 bridge，无需额外配置；可通过 `bridgeIngressUrl` 覆盖为远端地址。

---

## 快速开始

```bash
bun install
bun run docs:check
bun run typecheck
bun run test
```

## OpenCode 插件安装（本仓库阶段）

本阶段推荐使用 **本地源码方式** 对接插件，而不是 npm 发布安装。

1. 克隆本仓库并执行 `bun install`
2. 在 OpenCode 侧按官方插件文档配置“本地插件路径/源码加载”
3. 指向本仓库 `packages/opencode-plugin`

> 说明：当前 `packages/opencode-plugin` 以开发骨架与工具模块为主，适合与 bridge/harness 联合验证。

OpenCode 插件文档：
- https://opencode.ai/docs/plugins/

## Bridge 使用方式（本仓库阶段）

`packages/feishu-bridge` 当前用于桥接核心能力开发与验证：

- 配置与签名鉴权
- SQLite 持久化基础
- plugin-ingress 请求处理
- 入站/出站服务层契约

建议工作流：

1. 按 Feishu 配置章节准备必要配置项
2. 通过本仓库测试与 harness 验证桥接逻辑
3. 以 `bun run test` 作为主验证入口

## 飞书配置（Feishu）

详细文档：`docs/operations/feishu-app-setup.md`

最小前置要求：

- 飞书企业自建应用（enterprise self-built app）
- 应用凭据与签名密钥安全管理
- 启用消息接收与卡片动作相关事件
- 提前设计长连接重连、幂等去重策略

Bridge 代码中已定义并校验的关键配置：

- `BRIDGE_PLUGIN_SHARED_SECRET`
- `BRIDGE_PLUGIN_HMAC_TOLERANCE_SECONDS`
- `BRIDGE_SQLITE_PATH`
- `BRIDGE_BINDING_TTL_SECONDS`
- `BRIDGE_LEDGER_TTL_SECONDS`

---

## 仓库结构

- `packages/shared`: v1 领域契约与映射工具
- `packages/opencode-plugin`: OpenCode 插件开发骨架
- `packages/feishu-bridge`: Bridge 配置/仓储/鉴权/服务层
- `tests/harness`: OpenCode↔bridge、Feishu↔bridge 离线模拟
- `tests/workspace`: workspace 级 smoke tests
- `tests/docs`: 文档契约检查

## 文档索引

- 架构总览：`docs/architecture/overview.md`
- 领域事件契约：`docs/contracts/domain-events.md`
- Feishu 配置前置：`docs/operations/feishu-app-setup.md`
