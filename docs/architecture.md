# 架构

## 目标与边界

在 iotabox 里提供 QQ 客户端能力 (基础聊天, 联系人, 会话, 媒体, 登录管理). iotabox 只当 UI 框架与能力宿主; QQ 协议, 账号会话与 SQLite 存储由 Cecilia 账号服务端负责.

- 不做: 在 webview 里跑协议或 Node, 运行 Cecilia 桌面客户端, 二次分发 Cecilia 桌面端.
- 上游: Cecilia 账号服务端 (纯 Node 24, 无 Electron), 许可证 GPL-3.0-only.

## 目录结构

```text
iotabox-plugin-cecilia/
  packages/
    plugin/          iotabox 插件: manifest, React UI, 客户端状态与协议调用
    gateway/         Cecilia 账号服务端接入层: Node 24 进程
    shared/          两端共享的协议消息与纯类型
  docs/
    architecture.md  本文件
  .husky/            pre-commit 与 commit-msg
  .whatsnext/        本地任务区, git info exclude
  AGENTS.md
  README.md
  LICENSE            GPL-3.0-only
```

## 包职责

| 包                 | 运行位置        | 职责                                                                                                                |
| ------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------- |
| `packages/plugin`  | iotabox webview | 插件界面, 会话与消息缓存, 登录页 (二维码), 通过 `ctx.process` 拉起 gateway, 通过 `ctx.net.ws` / `ctx.net.http` 通信 |
| `packages/gateway` | 本机 Node 24    | 托管 Cecilia 账号服务端, 对外提供 WS/JSON RPC 与事件推送, 媒体代理, 语音 silk 解码, 文件分块上传转发                |
| `packages/shared`  | 两端共享        | 协议信封, 请求/响应与事件类型, 领域模型类型; 零运行时依赖                                                           |

依赖方向: `plugin -> shared`, `gateway -> shared`. 单向, 不反向.

## 运行形态

```text
iotabox 宿主 (webview)
  |  ctx.process.spawn (托管子进程, 读 stdout ready 行)
  |  ctx.net.ws   (JSON RPC 与 updates 推送)
  |  ctx.net.http (媒体代理下载/上传)
gateway 进程 (Node 24, 由插件拉起或用户常驻)
  |  Cecilia 账号服务端接入层
  |  数据目录, 日志, 加密凭据 (本机, 不入库)
Cecilia 账号服务端
  |  @acidify/core 协议实现
QQ 服务器 (需要 Lagrange V2 签名服务)
```

- 插件实例关闭时 gateway 可继续常驻 (`scope: "host"` 进程), 新实例重连; 也支持连接用户手动启动的服务地址.
- 登录二维码来自账号服务端登录状态的 updates, 不需要 Cecilia 桌面端.
- 媒体下载, 缓存, 语音解码与 CDN 代理放 gateway 侧, 插件只消费端点.

## 协议与传输

- 外部边界定为 gateway 的 WS/JSON + HTTP 媒体端点, 插件不直接接触 Cecilia 的 h2c + CBOR 协议.
- gateway 对接 Cecilia 官方账号服务端: 不修改上游, 在 `packages/gateway/src/cecilia/` 内 vendor 少量 h2/CBOR 客户端代码 (GPL 署名), 通过 HTTP/2 连接 `cecilia-server` 的控制面与 Core RPC.
- 最小验证脚本: `packages/gateway/src/verify.ts`, 用 `CECILIA_SERVER_ENTRY=<cecilia-server dist/index.mjs> pnpm --filter @iotabox-plugin-cecilia/gateway verify:cecilia` 运行.
- RPC 形状沿用 Cecilia Core RPC 的 path 与入参, 还是裁剪成插件专用接口, 见任务 `feat/qq` 待定项.

## 数据与隐私

- 运行期数据全部在 iotabox 插件数据目录或用户指定目录中; 仓库 `.gitignore` 忽略 `data`, `.env`, 日志.
- 不入库: 签名服务 token, 主密钥, session/ticket, 登录二维码, 消息数据库, 媒体缓存, 日志.
- 日志与截图脱敏, 不打印 token, session, 二维码与消息正文.
- 引用或适配 Cecilia 上游代码时保留 GPL-3.0-only 许可与来源说明.

## 构建与分发

- 插件产物: `packages/plugin` 打包为 iotabox 外部插件目录 (`manifest.json`, `index.js`, 可选 `index.css`), react 与 `@iotabox/*` 作为宿主共享模块不打包.
- gateway 产物: `pnpm --filter @iotabox-plugin-cecilia/gateway build` 用 tsdown 打成 `packages/gateway/dist/index.mjs` (内联 ws, silk-wasm 与 shared) 并复制 `silk.wasm`.
- 发布组装: `pnpm --filter @iotabox-plugin-cecilia/gateway package -- --cecilia-repo <Cecilia 仓库路径>` 生成 `packages/gateway/release/gateway/` 与 `release/cecilia-server/` (`index.mjs` 加 `@acidify/core`, `fflate`, `ws`), 该目录不入库.
- 运行环境需要 Node 24 (`node:sqlite`); 后续可选择随插件分发 `node.exe` 或要求系统 Node.

## 当前状态

- gateway 已完成 G0 到 G8: 入口/配置/日志, WS/JSON 服务与鉴权, cecilia-server 托管与 attach 模式, 控制面与 Core RPC 桥接, updates 广播, 媒体代理/缓存/silk 解码/分片上传, 单文件构建与发布组装.
- 插件 UI 与插件侧拉起 gateway, gateway.json 复用/重连逻辑待实现.

## 待定

- 插件侧 gateway 复用与 Windows 强杀后的 cecilia 子进程兜底清理.
- 媒体缓存容量上限与清理策略.
- 是否随仓库分发 release 产物或由发布流程打包.
