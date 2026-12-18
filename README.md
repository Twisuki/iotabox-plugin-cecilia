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
