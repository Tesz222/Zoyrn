# CONTEXT.md — 代码库与环境情报扫描（Stage ① `taiyi-intel-scan`）

> 扫描时间：2026-12-30 18:36 (+08:00)  
> 变更标识：`slogan-v1-mvp`  
> 目标工程根目录：`E:\Projects_Hermes\03_Personal_Projects\Slogan`

---

## 1. 工作区与目录拓扑

| 路径 | 角色 | 状态 |
| --- | --- | --- |
| `E:\Projects_Hermes\03_Personal_Projects\Slogan` | Slogan 正式工程目录（纯英文路径） | 已初始化 `.taiyi/`，尚无代码脚手架 |
| `E:\Projects_Hermes\03_Personal_Projects\Slogan_Files` | 过程文档归档（需求表单 HTML/MD、反馈单） | 已迁入 3 份需求文档，与工程代码物理隔离 |
| `E:\Projects_Hermes\reference\anxu-rs` | 参考实现（MIT 净室 Rust 重写） | 含 `anxu-core`（28 个 `.rs`）、`anxu-cli`、`anxu-tui`（4 个 `.rs`）、6 份架构/差距文档 |
| `E:\Projects_Hermes` | 上级 Git 工作区（当前分支 `main`） | 顶层目录已全部纯英文化，规避 Rust/Node/Tauri 路径编码问题 |

> **Git 策略待确认项（将在 Stage ③ ADR 固化）**：`Slogan` 作为大型独立桌面工程，建议在 `E:\Projects_Hermes\03_Personal_Projects\Slogan` 内独立管理 Git 历史（或在父仓忽略/独立仓库），避免与个人笔记/教程混用提交记录。

---

## 2. 本机研发与门禁工具链现状

| 工具 | 检测结果 | 版本 / 路径 | 九阶段用途与兜底方案 |
| --- | --- | --- | --- |
| `rustc` / `cargo` | 可用 | `1.96.1` (`C:\Users\Z\.cargo\bin\`) | Tauri 2 Rust 后端、`slogan-core`、`slogan-cli` 编译与 `cargo test` |
| `Visual Studio 2022` | 可用 | Visual Studio Community 2022 | Windows MSVC 链接器（Rust/Tauri 构建依赖；需在需要时通过 Developer Shell 或自动探测加载 `cl.exe`） |
| `node` / `npm` / `pnpm` | 可用 | Node `v26.5.1` / npm `11.17.0` / pnpm `12.16.1` | React + TypeScript 前端构建、Vitest 单测、Playwright E2E |
| `git` | 可用 | `2.56.1.windows.2` | 工程版本管理、`<项目名>_bk` 影子备份同步验证 |
| `python` | 可用 | `3.13.17` | 辅助脚本、Schema 校验与工件渲染 |
| `semgrep` | 未安装 | NOT FOUND | Stage ⑧ SAST：优先尝试安装/调用或以 `cargo clippy -D warnings` + `eslint` + `security-auditor` 规则审查替代并记录 |
| `trivy` | 未安装 | NOT FOUND | Stage ⑧ 漏洞扫描：优先尝试安装/调用或以 `cargo audit` + `pnpm audit` 替代并记录 |
| `taiyi` / `openspec` / `harness-check` | 未安装 | NOT FOUND | 采用 `Slogan/.taiyi/changes/<slug>/` 规范化本地协议，完整生成 JSON+MD 工件与 `harness-checks.json` |

---

## 3. 参考实现情报摘要（`anxu-rs` 与官网/社区洞察）

### 3.1 `anxu-rs` 可借鉴资产（MIT，净室架构参考）
- **数据层设计**：`rusqlite` (bundled SQLite) + WAL 模式 + `foreign_keys = ON` + UUID v4 主键 + ISO-8601 UTC 时间戳 + `deleted_at` 软删除 + `VACUUM INTO` 热备份。
- **画布 5 表抽象**：`canvas_colors` / `canvas_notes` / `canvas_cards` / `canvas_lines` / `canvas_times` —— 证明“不侵入原文件，用外挂元数据表构建画布”简洁且可扩展。
- **本地 MCP Server**：`tiny_http` / 本地 HTTP JSON-RPC 2.0（`initialize` / `tools/list` / `tools/call`），`off / read / write` 三档权限与 Bearer Token 鉴权，端口可配。
- **架构分层**：`core`（纯领域与 SQLite 库，零 UI 依赖）与前端/CLI 解耦，天然支持高覆盖率 Rust 单元测试与伴生 CLI。

### 3.2 `anxu-rs` 与原版案序的明确局限（Slogan 的超越点）
1. **领域绑定过死**：原版围绕建筑/规划设计院（局审/部审/经纬度地图），不贴合跨学科研发工程师（硬件、FPGA、嵌入式、软件、算法、科研）。
2. **缺少图形画布与文件监听**：`anxu-rs` 只有 TUI + CLI，无真实思维导图画布、无实时 File Watcher、无自动版本成组与文件预览。
3. **绝对路径强耦合**：原版绑定本机绝对路径，导致跨 Windows/Linux 或通过 Git/WebDAV 同步时全图断链。
4. **“文件关系”与“更新了什么”弱化**：缺少文件活性区分（活文件 vs 静态记录）、语义关系边、半自动变更摘要捕获以及 `<项目名>_bk` 无污染影子 Git 备份。
5. **AI 仅为被动 MCP**：缺少工作台内置的「Agent 浮动控制小窗」，无法在不切换窗口的情况下直接驱动 Agent 处理当前项目上下文。

---

## 4. 关键技术风险与早期缓解策略

| 风险 | 影响 | 缓解策略 |
| --- | --- | --- |
| 工程体量大（V1 23 项 P0 + V2 23 项 P1 + V3 7 项 P2） | 单次迭代范围失控导致烂尾 | 严格分层交付：本变更 `slogan-v1-mvp` 聚焦 **V1（P0）完整闭环 + 9 大主导航骨架**；V2/V3 作为后续独立变更接力 |
| `_bk` 影子 Git 仓因大二进制文件膨胀 | `.git` 体积暴涨、同步卡死 | 从 V1 起采用**分层备份**：文本/中小文件进 Git，超阈值大文件默认仅存元数据 + SHA-256 指纹 + 变更说明 |
| 跨平台路径差异（Windows `\` vs Linux `/`） | 同步后断链、测试平台耦合 | 数据库强制存 `root_id + POSIX 相对路径`，本机独立维护 `local_roots` 映射表 |
| 大目录扫描与千级画布节点卡顿 | UI 掉帧、启动阻塞 | Rust 后台线程扫描 + 内置构建产物忽略规则（`.gitignore`/Vivado/Altium/`target`/`node_modules`）+ 画布虚拟化/懒加载与专注过滤器 |
| 首次大型桌面工程（Tauri 2 + React + SQLite） | 架构边界不清导致返工 | 坚持 `slogan-core` 纯 Rust 核心 + 明确 IPC 契约 + 完整 TDD 与 Playwright E2E 验证 |
