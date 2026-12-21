# iotabox-plugin-cecilia

iotabox 的 QQ 插件, 后端复用 Cecilia 账号服务端.

- 许可证: GPL-3.0-only, 见 [LICENSE](./LICENSE)
- 架构说明: [docs/architecture.md](./docs/architecture.md)
- 任务与设计记录: `.whatsnext/` (本地, 不入库)

## 状态

初始化阶段. 当前只有仓库骨架与工作区, 功能实现见本地任务 `feat/qq`.

## 需要

- Node 24 以上, pnpm 11 以上
- 用于登录 QQ 的 Lagrange V2 签名服务地址与 token (仅本机配置, 不入库)

## 开发

```bash
pnpm install
pnpm check
pnpm lint
```

## 构建

```bash
# gateway 单文件产物: packages/gateway/dist/index.mjs 与 silk.wasm
pnpm --filter @iotabox-plugin-cecilia/gateway build

# 组装发布目录 release/gateway 与 release/cecilia-server
# 需先在 Cecilia 仓库执行 pnpm build:server
pnpm --filter @iotabox-plugin-cecilia/gateway package -- --cecilia-repo <Cecilia 仓库路径>
```

`packages/gateway/release/` 为构建产物目录, 不入库.

插件构建:

```bash
pnpm --filter @iotabox-plugin-cecilia/plugin build
```

产物在 `packages/plugin/dist/` (`manifest.json`, `index.js`, `index.css`), 可在 iotabox 插件管理中导入该目录.
首次打开插件时填写 gateway 入口与 cecilia-server 入口的完整绝对路径 (不要写 `...` 省略), 例如:

```text
C:/Users/<用户名>/iotabox-plugin-cecilia/packages/gateway/release/gateway/index.mjs
C:/Users/<用户名>/iotabox-plugin-cecilia/packages/gateway/release/cecilia-server/index.mjs
```

插件会用 Node 24 拉起 gateway 并自动复用已有实例.
