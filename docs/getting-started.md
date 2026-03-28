# 快速入门指南

本指南面向仓库开发者，覆盖从克隆仓库到运行完整测试套件的全流程开发工作流。

> 如需完整的用户侧安装配置步骤（含飞书配置），请参阅 [README.md](../README.md)。

## 前置要求

- [Bun](https://bun.sh) 1.x
- Node.js 20+（Bridge CLI 运行时依赖）
- Git

## 安装依赖

```bash
git clone <repo-url>
cd opencode-notify
bun install
```

`bun install` 会安装 monorepo 根目录及所有 workspace 包（`packages/shared`、`packages/opencode-feishu-plugin`、`packages/feishu-bridge`）的依赖。

## 构建

### 构建 Bridge CLI

```bash
bun run build:bridge
```

输出目录：`packages/feishu-bridge/dist/`，包含可执行的 `opencode-bridge` CLI 入口（Node 20+ 运行）。

### 类型检查

```bash
bun run typecheck
```

对所有 workspace 包执行 TypeScript 类型检查，不输出编译产物。

## 测试

### 运行全部测试

```bash
bun run test
```

测试套件包括：

- `tests/harness/` — 离线端到端 harness：模拟 OpenCode 生命周期事件和飞书入站事件，验证完整投递与回复解析流程，无需真实网络连接
- `tests/workspace/` — workspace 级 smoke 测试（含 CLI 包 bin smoke）
- `tests/docs/` — 文档契约检查

> 注意：使用 `bun run test`，而非 `bun test`。测试框架为 vitest，运行于 Node 环境。

### 仅运行 harness 测试

```bash
bun run test tests/harness
```

### 仅运行文档契约检查

```bash
bun run docs:check
```

`docs:check` 验证 README 和 `docs/` 目录中的必需文件与关键标题是否存在。文档结构变更后，需同步更新 `tests/docs/docs-check.ts` 中的契约。

## 文档契约

文档契约定义在 `tests/docs/docs-check.ts` 中，通过以下命令验证：

```bash
bun run docs:check
```

如果修改了 README 或 docs/ 的必需标题，需要同步更新 `REQUIRED_DOCS` 数组中对应的 `headings` 列表。

## 项目脚本一览

| 脚本 | 说明 |
|---|---|
| `bun install` | 安装所有依赖 |
| `bun run typecheck` | TypeScript 类型检查 |
| `bun run test` | 运行全部测试 |
| `bun run docs:check` | 验证文档契约 |
| `bun run build:bridge` | 构建 Bridge CLI |
| `bun run opencode-bridge -- <args>` | 从仓库源码运行 Bridge CLI |
