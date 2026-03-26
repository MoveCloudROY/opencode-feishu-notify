# 文档索引

欢迎来到 feishu-opencode-plugin 深度文档。本文档面向仓库开发者与 Bridge 运维者，提供概念说明、架构详解、功能参考与接口规格。

如果你是第一次使用本项目，请先阅读 [README.md](../README.md) 完成基本安装与配置。

## 文档结构

### 入门

- [快速入门指南](getting-started.md) — 安装依赖、构建、测试、文档验证的完整开发工作流
- [核心概念](core-concepts.md) — Plugin、Bridge、Domain Event、Binding 等关键术语定义
- [架构说明](architecture.md) — 包边界、运行时流、存储层与系统约束

### 功能说明

- [功能总览](features/overview.md) — 所有已实现能力概览与跳转链接
  - [Plugin → Bridge 投递流程](features/plugin-to-bridge-flow.md)
  - [人工回复等待循环](features/human-reply-loop.md)
  - [Bridge CLI](features/bridge-cli.md)
  - [持久化与重启恢复](features/durability-and-restart.md)
  - [本地优先连接](features/local-first-connectivity.md)
  - [测试与 Harness](features/testing-and-harness.md)

### 接口参考

- [接口总览](apis/overview.md) — 所有公开接口概览
  - [Plugin API](apis/plugin-api.md) — 插件发布与等待回复接口
  - [Bridge CLI API](apis/bridge-cli-api.md) — CLI 命令与环境变量规格
  - [Plugin Ingress API](apis/plugin-ingress-api.md) — HTTP ingress 鉴权、操作与状态码
  - [Domain Events API](apis/domain-events-api.md) — v1 领域事件类型与约束

## 面向不同读者

| 角色 | 推荐阅读路径 |
|---|---|
| **Bridge 运维者** | README → [Bridge CLI API](apis/bridge-cli-api.md) → [Plugin Ingress API](apis/plugin-ingress-api.md) |
| **仓库开发者** | [快速入门](getting-started.md) → [核心概念](core-concepts.md) → [架构说明](architecture.md) → [测试与 Harness](features/testing-and-harness.md) |
| **集成开发者** | README → [Plugin API](apis/plugin-api.md) (运行时插件与 SDK) → [Domain Events API](apis/domain-events-api.md) |
