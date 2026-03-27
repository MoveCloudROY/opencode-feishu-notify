# 功能总览

本页汇总 feishu-opencode-plugin 项目当前已实现的所有功能，并提供指向各功能详细说明页的链接。

## 已实现功能

| 功能 | 说明 | 详细页面 |
|---|---|---|
| Plugin → Bridge 投递流程 | Plugin 将 OpenCode 任务事件签名后投递至 Bridge | [plugin-to-bridge-flow.md](plugin-to-bridge-flow.md) |
| 人工回复等待循环 | Plugin 等待飞书用户回复，Bridge 持久化并供轮询 | [human-reply-loop.md](human-reply-loop.md) |
| Bridge CLI | `opencode-bridge start` 命令行工具 | [bridge-cli.md](bridge-cli.md) |
| 持久化与重启恢复 | SQLite 持久化投递与回复状态，重启后可恢复 | [durability-and-restart.md](durability-and-restart.md) |
| 本地优先连接 | Plugin 默认连接本地 Bridge，支持远端覆盖 | [local-first-connectivity.md](local-first-connectivity.md) |
| 测试与 Harness | 离线端到端 harness，无需真实飞书连接 | [testing-and-harness.md](testing-and-harness.md) |
| Plugin 事件钩子与心跳 | 插件监听 OpenCode 会话事件并定期发送心跳 | [plugin-hooks.md](plugin-hooks.md) |

## 当前不包含的能力

以下能力当前未在本仓库中实现：

- 完整生产部署编排（容器化、运维自动化）
- Feishu 消息模板渲染（卡片样式定制）
- 多用户并发等待（v1 每用户单活跃等待限制）
- Bridge HTTP host/port 的环境变量覆盖

## 验证方式

所有功能均可通过以下命令在本地离线验证：

```bash
bun run test
```

详见：[测试与 Harness](testing-and-harness.md)
