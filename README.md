# Slogan — 面向全工种研发工程师的本地优先工程画布与变更大脑

> **版本**：`v0.1.0`（V1 MVP）· **技术栈**：Tauri 2 + Rust (`slogan-core`) + React 19 + TypeScript + SQLite (WAL/FTS5)  
> **视觉风格**：新拟物派浅色默认工作台（`#e0e5ec` 同色光影材质）+ 低噪扁平暗色模式，通过 WCAG 2.1 AA 双主题无障碍审计。

## 核心特性（V1 MVP）

- **精准 8 大一级主导航**：`待办` → `项目` → `导图` → `工作台` → `知识库` → `资料库` → `通讯录` → `智能体`（外加案头收件箱、随手记与设置）。
- **无侵入目录映射 & 跨机零断链**：挂载任意异构本地工程目录（原目录 0 污染）；数据库统一存 `root_id + POSIX 相对路径`，Windows ↔ Linux 换机只需重指一次本机路径。
- **方案 A 通用研发分类体系**：6 种预设工程形态 + 自定义模板、3 种文件活性（`活文件` / `静态记录` / `定稿基线`）、7 种通用工程角色与 5 类跨节点语义关系边（`依据` / `产出` / `验证` / `演进` / `整改`）。
- **`<项目名>_bk` 影子 Git 分层备份 & “更新了什么”捕获**：硬锁 `_bk` 后缀与防嵌套保护；文本与中小文件（默认 `<=20MB`）进 Git 追踪 Diff，大二进制仅写入 `.slogan-manifest.json`（SHA-256 指纹）防 `.git` 爆盘；活文件修改静默入队并支持一句话/Agent 总结后一键提交。
- **通讯录参照 IPOP 内网检索**：严格限制 RFC 1918 私有网段（上限 `/22`），无特权并发探测 + 系统 ARP 解析 + 静态 OUI 厂商识别，一键录入通讯录。
- **双向智能体**：内置 `127.0.0.1` HTTP MCP Server（`off/read/write`、Bearer Token、写操作审计与单步撤销）+ 工作台右下角浮动 Agent 控制小窗（`Ctrl+J`，上下文胶囊 + 预览应用）。
- **100% 离线隐私**：KaTeX 字体与代码高亮全本地打包，零外网 CDN、零商业账号、零遥测，支持单一 SQLite `VACUUM INTO` 热备份。

## 快速开始与验证命令

```powershell
# 1. 安装前端依赖
pnpm install

# 2. 启动前端预览（默认安全端口 15173，规避 Windows Hyper-V 保留段）
pnpm dev

# 3. 运行全量自动化验证
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
pnpm typecheck
pnpm test
pnpm build
npx playwright test
```

## 目录结构

```text
Slogan/
├── crates/slogan-core/   # 纯 Rust 领域核心库（18 个模块、30 SQLite 表 + FTS5、MCP、_bk 引擎、IPOP 检索）
├── src/                  # React 19 + TS 新拟物派桌面前端（8 大主页面 + 5 全局叠加层 + XSS 净化）
├── src-tauri/            # Tauri 2 桌面壳配置
├── e2e/                  # Playwright 真浏览器 E2E 与 axe-core WCAG 2.1 AA 审计
└── .taiyi/               # 九阶段 + 归档完整研发规范工件（01_change ~ 10_archive）
```
