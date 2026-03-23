# 持久化与重启恢复

## 功能概述

Bridge 将投递记录、用户绑定关系、入站事件和回复解析状态全部持久化至 SQLite，保证在 Bridge 进程重启后，Plugin 的轮询仍能获取已到达的回复，不会因为进程重启而丢失状态。

## 持久化内容

| 数据类型 | 存储表 | 描述 |
|---|---|---|
| 用户绑定 | `bindings` | OpenCode 任务与飞书 `open_id` 的关联关系 |
| 出站投递记录 | `outbound_deliveries` | 已接收的 Domain Event 投递记录（含 dedupeKey） |
| 入站飞书事件 | `inbound_events` | 从飞书长连接接收的入站事件（含 dedupeKey） |
| 回复解析结果 | `resolved_replies` | 已解析的人工回复（供 Plugin 轮询） |
| 拒绝记录 | `rejections` | 被拒绝的回复记录 |

## 存储配置

SQLite 数据库路径通过 `BRIDGE_SQLITE_PATH` 环境变量控制：

```bash
# 默认路径
BRIDGE_SQLITE_PATH=.data/feishu-bridge.sqlite

# 自定义路径
export BRIDGE_SQLITE_PATH=/var/data/bridge.sqlite
bun run opencode-bridge -- start
```

## 重启恢复行为

1. Bridge 启动时调用 `prepareSqliteDatabase(storage)` 执行 schema migration
2. 已写入 SQLite 的回复解析结果在进程重启后完整保留
3. Plugin 在 Bridge 重启后重新发起 `poll_resolved_reply`，可获取重启前已到达的回复
4. 幂等去重通过 `dedupeKey` 保证：重复写入同一事件不会产生重复记录

## StorageDriver 接口

Bridge 通过 `StorageDriver` 接口抽象底层 SQLite 驱动，支持两种适配器：

- **Node 适配器**（`createNodeStorageDriver`）：基于 `better-sqlite3`，用于生产和测试
- **Bun 适配器**：基于 Bun 内置 SQLite，适用于 Bun 运行时

测试环境可使用内存数据库（`:memory:`）：

```typescript
const storage = createNodeStorageDriver(":memory:");
```

## TTL 配置

| 变量名 | 默认值 | 影响范围 |
|---|---|---|
| `BRIDGE_BINDING_TTL_SECONDS` | `86400`（24 小时） | 用户绑定记录有效期 |
| `BRIDGE_LEDGER_TTL_SECONDS` | `604800`（7 天） | 投递账本记录有效期 |

TTL 到期后，相关记录在逻辑上过期，轮询结果可能返回 `expired` 状态。

## 实现位置

- StorageDriver 接口：`packages/feishu-bridge/src/db/driver-port.ts`
- Node 适配器：`packages/feishu-bridge/src/db/adapters/node-adapter.ts`
- SQLite migration：`packages/feishu-bridge/src/db/sqlite.ts`
- 仓储层：`packages/feishu-bridge/src/db/repositories.ts`
- 回复解析运行时：`packages/feishu-bridge/src/services/reply-resolution/`

## 约束

- SQLite 无加密；敏感数据（如回复文本）以明文存储
- 无自动 vacuum 或归档策略；长期运行需人工管理数据库大小
- 不支持多进程共享同一 SQLite 文件（单进程模型）
- 重启恢复仅适用于回复解析结果；长连接运行时（InMemoryLongConnectionRuntime）的内存状态不持久化
