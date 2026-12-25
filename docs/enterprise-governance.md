# 企业桌面权限与上游同步

本文件说明企业构建如何消费 Tabby Enterprise v2 策略。管理端的配置和升级验收见同级仓库 `tabby-enterprise/docs/07-桌面权限与升级验收.md`。两个仓库可以独立构建。

## 运行时约定

- 企业登录的本地账户必须是普通用户。版本 2 的策略由控制面按成员计算，`policy.desktop.permissions` 经静态白名单和插件应用标识检查后，同时写入该成员的本地权限和桌面策略缓存。`/api/auth/me` 和 `/api/enterprise/snapshot` 应返回相同的权限集合。旧控制面沿用兼容映射。普通版不依赖企业控制面。
- 页面使用 `enterprise/EnterpriseContext.tsx` 和 `components/AuthGuard.tsx` 更新当前成员的导航。仅隐藏菜单无法代替操作授权。登录成员的本地路由经过 `api/deps.py` 和 `api/common/desktop_access.py`，按实际路由函数检查。WebSocket、后台调度、专家工具、协同、通道、插件等独立入口也要在执行时重新检查。
- 桌面服务使用已建立的企业会话和设备登记信息访问控制面。浏览器事件只触发刷新。由后端重新请求设备命令并核对当前本地账户后，才可执行清理。界面关闭时，服务的后台刷新仍然运行。会话过期、停用或登出时撤下该成员的授权。不要在另一位用户重新登录后继续应用上一会话的迟到响应。
- `infra/enterprise_gateway.py` 管理桌面代理的本机凭证。它通过回环入口使用成员模型令牌，遇到 401 仅在转发响应之前刷新重试一次。`infra/agents/enterprise_models.py` 在每次执行时核对用户、模型用途和最新许可。托管供应商的本地代理凭证不能作为个人供应商密钥改配至其他地址。
- `infra/enterprise_channels.py` 只对允许的企业实例获取配置。运行时按通道类型处理并验证字段。数据库中的托管通道行保存标记，配置改变时重新加载密封的凭证。适配器目录、实际运行时注册和第三方连通性要分别检查。
- `infra/enterprise_inventory.py` 上报可选的资源元数据。`infra/enterprise_security.py` 合并企业安全底线。`infra/enterprise_wipe.py` 仅清理受支持的企业本地账户，保留共享和不明确归属的数据。`desktop/src/main/storage/enterprise-policy.ts` 从已认证服务回复中筛选 Electron 可消费的设置。

## 多账号、设备设置和文件同步

- 一个桌面进程只有一个前台账号。后台轮询其他账号时只更新该成员的授权并处理待执行的设备命令。切换前台账号时撤下旧模型、语音、追踪、环境与沙箱设置。旧请求不能替换新账号的凭证，后台账号退出也不会清除前台设备设置。
- Electron 通过打包后的 `octop://` 代理或由它启动的 Vite 子进程接收成功的策略响应。开发代理只经父子进程管道转交设备设置、更新权限与升级配置。独立启动的网站没有这条管道。退出前台账号后恢复本机设置，主进程日志仅记录受管字段的数量。
- 只有新专家默认采用强制同步。已有本地工作区在成员确认后才上传，清单核对失败时可以重试。擦除前的严格补传包含已停用的云端专家，读不到文件、目录、上传许可或完整回执时保留本地资料。普通定时同步遇到不可读文件时保留云端旧记录。
- 运行 `tests/unit/test_desktop_fixes.py` 和 `tests/integration/test_enterprise_migration.py` 检查撤权、任务恢复、后台会话和文件迁移。开发代理与主进程的顺序测试分别位于 `dashboard/vite/enterprise-policy.test.ts` 和 `desktop/src/main/storage/enterprise-policy.test.ts`。

## 权限登记表

以下分类以 1.0.3 代码为基准。静态对照表可用 `scripts/check_enterprise_parity.py` 核对。新增能力按成员、管理后台、本机运维或企业禁用确定归属。

### 可按企业角色和资源授予的 35 个官方键

| 功能 | 官方键 |
|---|---|
| 专家、工具和自动化 | `experts`、`subagents`、`tools`、`agent_plugins`、`tasks` |
| 协同和设备 | `bridge`、`channels`、`desktop`、`mobile`、`browser`、`terminal`、`cloud` |
| 知识库和连接器 | `knowledge_bases`、`knowledge_settings`、`connector_enabled`、`connector_builtin`、`connector_custom` |
| 模型 | `providers`、`ollama_models`、`onnx_models`、`model_generation`、`model_decision`、`voice`、`search` |
| 安装和外观 | `skills`、`skill_builtin`、`skill_packages`、`skill_market`、`plugin_market`、`themes` |
| 个人设置 | `memory`、`mbti`、`envs`、`token_usage`、`update` |

### 企业增加的 29 个细分键

| 功能 | 细分键 |
|---|---|
| 模型与对话 | `chat`、`model_chat`、`model_embedding`、`model_phone`、`personal_providers` |
| 手机与电脑 | `mobile_adb`、`mobile_pair`、`mobile_view`、`mobile_control`、`mobile_tasks`、`computer_use` |
| 工作台与执行 | `workbench`、`workspace_git`、`git_push`、`acp`、`managed_agents`、`acp_unattended`、`bridge_local`、`bridge_remote` |
| 协作与数据 | `teams`、`projects`、`agent_mcp`、`memory_sharing`、`memory_transfer`、`proactive_care`、`data_export` |
| 配置与安装 | `connector_oauth`、`channel_config`、`skill_install` |

### 仅管理后台或本机运维可控制的 22 个官方键

| 职责 | 官方键 | 企业版处理 |
|---|---|---|
| 组织与身份 | `admin_console`、`users`、`user_roles`、`user_groups` | 在企业后台分配管理权，禁止普通桌面用户提升为本机管理员 |
| 登录 | `sso_feishu`、`sso_wecom`、`sso_dingtalk`、`sso_oidc`、`sso_ldap`、`captcha` | 在平台与企业登录设置中配置，桌面只消费允许的登录方式 |
| 安全 | `security_hitl`、`security_filesystem`、`security_pii`、`security_tool_guard`、`security_skill_scan` | 角色锁、租户安全规则和受控安装。保留主机级扫描器和环境配置边界 |
| 内容与观测 | `plugins`、`memory_defaults`、`observability` | 企业插件目录、授权与许可证、记忆默认值、平台配置的追踪 |
| 部署 | `app_config`、`backup`、`storage_backends`、`tls` | 企业限定后端类型、默认项与设备备份。机器配置、实例恢复、证书、存储凭据与数据迁移由运维负责 |

`plugin_app:插件标识:应用标识` 只允许显式授予，仍需通过插件许可和资源组校验。用户自有模型、服务账号和设备凭证不得混用。不能根据一个导航页出现就推断其中的全部操作有权执行。

## 每次合入上游

1. 运行 `python3 scripts/check_enterprise_parity.py`。该命令比较官方权限、页面、导航权限表、API 挂载、HTTP 与 WebSocket 操作、内置工具、企业工具、连接器和通道。变更将产生可审查差异并返回非零状态。
2. 确认每个新增入口属于谁。成员能力在两个仓库的权限清单与测试向量同时登记。后台和运维权限保留在 `MACHINE` 中。新增操作同时检查数据可见性、角色授权、撤权、后台任务、已建立的连接以及非企业模式。
3. 使用 `python3 scripts/check_enterprise_parity.py --candidate` 输出候选清单。评审后再更新 `docs/enterprise-surface.json`。禁止直接覆盖以跳过评审。CI 的静态清单不能判断运行时插件注册或第三方协议是否实际可用。
4. 两仓并排时，在企业仓库运行 `make check-enterprise`。再执行本仓库的后端测试、前端类型检查、Vitest、企业构建和 Electron 主进程测试。
5. 发布前使用独立的桌面数据目录和专用测试租户。验证成员增加与撤销权限、切换账户、策略过期、设备被吊销和最低版本阻断。只对可丢弃的受管账户验证擦除，不操作真实设备或个人工作区。
