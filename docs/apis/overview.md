# 接口总览

本页汇总 feishu-opencode-plugin 项目中所有面向用户的稳定接口与配置契约。

> **重要提示**：本仓库中的内部实现细节（如仓储层方法、运行时 seam 接口）不属于稳定公开接口，可能随版本变化。本文档仅记录明确作为用户入口的接口。

## 接口分类

### Plugin 侧接口

面向 OpenCode 插件开发者，用于将事件投递至 Bridge 并管理等待回复流程：

- [Plugin API](plugin-api.md) — `BridgePublisher` 和 `BridgeAwaitHumanReplyClient` 的使用方式

### Bridge 侧接口

面向 Bridge 运维者，用于配置和运行 Bridge 服务：

- [Bridge CLI API](bridge-cli-api.md) — `opencode-bridge` CLI 命令与环境变量规格
- [Plugin Ingress API](plugin-ingress-api.md) — HTTP ingress 端点的鉴权、操作与状态码

### 共享契约

面向所有集成方，定义跨组件的数据契约：

- [Domain Events API](domain-events-api.md) — v1 领域事件类型、用户 key、投递状态与守卫约束

## 快速跳转

| 我需要... | 查阅 |
|---|---|
| 从 Plugin 发送任务事件到 Bridge | [Plugin API → BridgePublisher](plugin-api.md#bridgepublisher) |
| 在 Plugin 中等待飞书用户回复 | [Plugin API → BridgeAwaitHumanReplyClient](plugin-api.md#bridgeawaithuman replyclient) |
| 配置 Bridge 环境变量 | [Bridge CLI API → 环境变量](bridge-cli-api.md#环境变量) |
| 了解 Plugin Ingress 的 HTTP 操作 | [Plugin Ingress API → 操作](plugin-ingress-api.md#支持的操作) |
| 了解 v1 领域事件类型 | [Domain Events API → 事件类型](domain-events-api.md#事件类型) |
