# iotabox-plugin-cecilia

只描述本仓库的架构与约定, 其余沿用全局 `AGENTS.md`.

## 项目

- iotabox 的 QQ 插件, 基于 Cecilia 账号服务端; 许可证 GPL-3.0-only, 引用上游代码时保持同许可与署名.
- 插件运行在 iotabox 的 webview, 无 Node; 后端能力由 gateway 进程 (Node 24) 提供.
- 隐私边界: 签名服务 token, 主密钥, session, 登录二维码, 消息数据库, 日志, 缓存一律不入库; `.env` 已忽略, 示例与日志必须脱敏.

## 结构

- `packages/plugin`: iotabox 插件 (manifest, React UI, 客户端状态与协议调用).
- `packages/gateway`: Cecilia 账号服务端接入层 (进程托管, WS/JSON 传输, 媒体代理, silk 解码).
- `packages/shared`: 两端共享的协议与纯类型, 零运行时依赖.
- 依赖方向: `plugin -> shared`, `gateway -> shared`; `plugin` 不引用 `gateway`, 不 import Node 模块.
- 任务与设计记录在 `.whatsnext/` (git info exclude, 不入库).

## 约定

- 插件只依赖 `@iotabox/types`, `@iotabox/ui`, `@iotabox/icons`, `react` 与 `shared`; 不打包 react.
- 插件 capability 按最小权限声明, 新增能力同步更新 `manifest.json`.
- 文案用中文, 代码标识符与注释用英文.
- 不写单元测试, 真机验证在 iotabox 中导入插件构建产物; 日常验证跑 `pnpm check` 与 `pnpm lint`.
- 提交信息走 commitlint, scope 取 `plugin` / `gateway` / `shared` / `repo` / `deps` / `release`.
