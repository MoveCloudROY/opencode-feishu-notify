# 本地优先连接

## 功能概述

Plugin 默认连接运行在同一机器上的本地 Bridge，无需任何额外配置。如需连接远端 Bridge（如部署在服务器上的 Bridge），可通过参数显式覆盖默认地址。

## 默认行为

Plugin 的默认 Bridge ingress 地址硬编码为：

```
http://127.0.0.1:4319/plugin-ingress
```

这个默认值定义在 `packages/opencode-feishu-plugin/src/sdk/bridge-publisher.ts`：

```typescript
export const DEFAULT_BRIDGE_INGRESS_URL = "http://127.0.0.1:4319/plugin-ingress";
```

只要 Bridge 以默认配置在本地运行（`opencode-bridge start`），Plugin 无需任何 URL 配置即可正常工作。

## 覆盖为远端地址

在 Plugin 初始化时，通过 `bridgeIngressUrl` 参数覆盖默认地址：

```typescript
import { createBridgePublisher } from "@feishu-opencode/opencode-feishu-plugin/sdk";

const publisher = createBridgePublisher({
  bridgeSharedSecret: "your-shared-secret",
  bridgeIngressUrl: "https://bridge.example.com/plugin-ingress"  // 覆盖默认
});
```

等待回复客户端同样支持覆盖：

```typescript
import { createBridgeWaitClient } from "@feishu-opencode/opencode-feishu-plugin/sdk";

const client = createBridgeWaitClient({
  bridgeSharedSecret: "your-shared-secret",
  bridgeIngressUrl: "https://bridge.example.com/plugin-ingress"
});
```

## Bridge 监听地址

Bridge 默认监听 `127.0.0.1:4319`。当前版本中，监听地址**不支持**通过环境变量覆盖。如需更改监听地址，需要修改 Bridge 源码。

## 本地开发典型场景

```
[本机]
  OpenCode 进程 (Plugin)  →  http://127.0.0.1:4319/plugin-ingress  →  opencode-bridge start
                                                                          ↕ 飞书长连接
                                                                      [飞书企业服务]
```

## 连接失败处理

- Plugin 的 `BridgePublisher` 在收到非 `202` 响应时会抛出异常
- `BridgeAwaitHumanReplyClient` 在收到非 `200` 响应（poll）或非 `202` 响应（binding）时会抛出异常
- Plugin 侧没有内置重试机制；连接失败由调用方处理

## 实现位置

- 默认 URL 常量：`packages/opencode-feishu-plugin/src/sdk/bridge-publisher.ts`（`DEFAULT_BRIDGE_INGRESS_URL`）
- 等待客户端：`packages/opencode-feishu-plugin/src/sdk/bridge-await-human-reply-client.ts`
- Bridge HTTP host 绑定：`packages/feishu-bridge/src/server/http-host.ts`
