# 测试与 Harness

## 功能概述

本仓库提供完整的离线测试套件，无需真实飞书连接即可验证 Plugin → Bridge 投递流程、HMAC 签名鉴权、SQLite 持久化、回复解析、幂等去重等核心行为。

## 测试结构

```
tests/
  harness/          离线端到端 harness
  workspace/        Workspace 级 smoke 测试
  docs/             文档契约检查
```

## 运行测试

```bash
# 运行全部测试
bun run test

# 仅运行 harness
bun run test tests/harness

# 仅运行文档契约检查（CLI 方式）
bun run docs:check
```

> 注意：使用 `bun run test`，而非 `bun test`。测试框架为 [vitest](https://vitest.dev)，运行于 Node 环境。

## Harness 设计

`tests/harness/` 中的 E2E harness 直接实例化 Bridge 应用层组件，绕过网络层，在进程内完整执行以下路径：

1. 创建内存 SQLite 存储（`":memory:"`）
2. 初始化仓储层、回复解析运行时、Plugin Ingress 处理器
3. 启动真实的 Node HTTP 服务器（随机端口）
4. 使用 `BridgePublisher` 或直接发送签名 HTTP 请求
5. 断言 SQLite 状态、HTTP 响应状态码、回复轮询结果

关键工具函数（`tests/harness/bridge-e2e.spec.ts`）：

```typescript
// 创建完整 Bridge harness（内存 SQLite + 随机端口 HTTP）
const createBridgeHarness = (storage?) => {
  // ... 返回 { app, repositories, httpHost }
};

// 发送签名 ingress 请求
const postSignedIngress = async (bridgeUrl, body) => {
  // ... 自动计算 HMAC 签名并发送
};
```

## 覆盖场景

Harness 覆盖的主要验证场景：

| 场景 | 测试位置 |
|---|---|
| 出站投递写入与 202 响应 | `bridge-e2e.spec.ts` |
| HMAC 签名验证（有效/无效/过期） | `bridge-e2e.spec.ts` |
| 绑定写入与查询 | `bridge-e2e.spec.ts` |
| 回复轮询（pending/success/expired） | `bridge-e2e.spec.ts` |
| 重启恢复（回复在进程重启后可查询） | `bridge-e2e.spec.ts` |
| 幂等去重（同一 dedupeKey 不重复写入） | `bridge-e2e.spec.ts` |

## Workspace Smoke 测试

`tests/workspace/package-bin-smoke.spec.ts` 验证：

- `opencode-bridge` CLI bin 在构建产物中可执行
- `--help` 命令正常输出并退出

这是对 CLI 打包完整性的基础验证。

## 文档契约测试

`tests/docs/docs-check.ts` 与 `tests/docs/docs-check.spec.ts` 验证：

- 所有必需的文档文件存在
- 必需的标题（headings）在对应文件中存在
- 契约通过精确字符串匹配（case-sensitive，trim 后比对）

```bash
# 文档契约检查（CLI）
bun run docs:check

# 文档契约单元测试（含缺失文件、缺失标题的失败场景）
bun run test tests/docs
```

## 长连接运行时在测试中的使用

测试使用 `InMemoryLongConnectionRuntime`，模拟飞书长连接：

```typescript
const app = createBridgeApp({
  longConnectionRuntime: new InMemoryLongConnectionRuntime(),
  // ...
});
```

`InMemoryLongConnectionRuntime` 实现了与真实长连接运行时相同的接口，支持直接调用 `deliverEnvelope()` 注入模拟入站事件，无需网络连接。

## 实现位置

- E2E harness：`tests/harness/bridge-e2e.spec.ts`
- Workspace smoke：`tests/workspace/package-bin-smoke.spec.ts`
- 文档契约：`tests/docs/docs-check.ts` / `tests/docs/docs-check.spec.ts`
- 内存长连接运行时：`packages/feishu-bridge/src/runtime/long-connection/in-memory-runtime.ts`

## 约束

- 测试不发出真实网络请求（不连接飞书 API）
- 测试不需要 `BRIDGE_PLUGIN_SHARED_SECRET` 环境变量（harness 内部硬编码测试密钥）
- `InMemoryLongConnectionRuntime` 的内存状态不持久化；重启恢复测试使用持久化内存存储模拟

## Bridge-Local 模拟命令

`opencode-bridge` 提供两个离线模拟命令，无需真实飞书连接即可模拟入站事件：

### `simulate-session-reply`

直接向 SQLite 写入已解析回复，模拟用户在飞书中发送文本回复：

```bash
opencode-bridge simulate-session-reply \
  --session-id sess-001 \
  --reply-text "approved"
```

### `simulate-session-authorization`

直接向 SQLite 写入授权决策，模拟用户批准或拒绝：

```bash
opencode-bridge simulate-session-authorization \
  --session-id sess-001 \
  --decision approve
```

这两个命令：
- 不需要飞书凭据（`BRIDGE_FEISHU_*` 环境变量）
- 直接操作 SQLite 数据库（通过 `BRIDGE_SQLITE_PATH` 配置）
- 需要会话已通过 `send-session-start` 预先创建
