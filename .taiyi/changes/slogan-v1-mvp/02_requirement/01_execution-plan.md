# Slogan V1 (MVP) 宏观可执行研发计划（Stage ② `superpowers/writing-plans`）

> **规划方法**：采用 Superpowers `writing-plans` 宏观路线 + 九阶段完整串联门禁；本计划定义 V1 的架构分层、垂直切片里程碑与验证路径，代码级 2–5 分钟细粒度 TDD 任务将在 **Stage ⑤ `05_task`** 中完全展开。

**Goal:** 构建面向全工种研发与科研工程师的本地优先桌面应用 **Slogan V1 (MVP)**，在不污染原工程目录的前提下实现多目录思维导图画布、文件活性与语义关系管理、`<项目名>_bk` 影子 Git 分层备份、活文件“更新了什么”半自动捕获、知识库/资料库/案头/待办与本地 MCP + 浮动 Agent 小窗闭环。

**Architecture:** 采用 Cargo Workspace + Vite/React/TypeScript 混合工程：`crates/slogan-core` 封装纯 Rust 领域模型、SQLite（`rusqlite` bundled）持久层、相对路径解析、文件扫描/监听、`_bk` 影子 Git 分层同步与本地 HTTP MCP 服务；`src-tauri` 薄封装 Tauri 2 IPC 命令与原生能力；`src/` 基于 React + TypeScript 实现 9 大一级导航、高性能思维导图画布、空格快览与浮动 Agent 控制小窗。

**Tech Stack:** Rust 1.96 (`rusqlite`, `notify`, `sha2`, `serde`, `tiny_http`, `ignore`), Tauri 2, React 19 + TypeScript + Vite, Vitest, Playwright, `axe-core` (WCAG 2.1 AA).

---

## 一、从 Stage ② 到 Stage ⑩ 的里程碑推进路线

| 阶段 | 目录 | 核心产出 | 退出门禁 |
| --- | --- | --- | --- |
| **② 需求（当前）** | `02_requirement/` | `01_execution-plan.md`、`02_requirement.json`、`03_REQUIREMENT.md`、`04_harness-checks.json` | 24 项 FR + 7 项 NFR 全部具备可量化 Given-When-Then AC，获用户过关 |
| **③ 技术设计** | `03_design/` | `01_adr/`（核心决策记录 ≥5 篇）、`02_design.json`、`03_DESIGN.md`（≥2 套整体与关键子系统架构比选）、`04_harness-checks.json` | `ecc/architecture-audit` 评审通过 + 用户过关 |
| **④ 交互与无障碍** | `04_ui-design/` | `01_ui-design.json`、`02_UI-DESIGN.md`（9 大页面信息架构、画布交互契约、键盘热键、Design Tokens、WCAG 2.1 AA 规范） | `web-design-guidelines` + `accessibility` 审查通过 + 用户过关 |
| **⑤ 任务切片** | `05_task/` | `01_tdd-plan.md`（2–5 分钟红绿重构步骤）、`02_task.json`、`03_TASK.md`、`04_harness-checks.json` | `writing-plans` + `test-driven-development` 打卡通过 + 用户过关 |
| **⑥ TDD 实现** | `06_dev/` | 按 6 个垂直切片完成 Rust 核心 + Tauri IPC + React UI + 全套红绿重构单测，输出 `01_dev-complete.json` | `cargo test` + `pnpm test` 全部 `exitCode: 0` |
| **⑦ 测试与验证** | `07_test/` | 单测/集成 + Playwright E2E + `axe-core` 无障碍复验 + `01_test.json` + `02_TEST.md` | `verification-before-completion` 证据齐全，0 阻断缺陷 |
| **⑧ 审查与安全** | `08_review/` | 健康基线 `01_health-report.md` + 派审循环 + SAST/漏洞审计 + `02_review.json` + `03_REVIEW.md` | 0 High/Critical 安全与结构问题 + 批准过关 |
| **⑨ 交付闭环** | `09_integration/` | 分支收尾、再次全量验证、Git Commit、`01_integration.json`、`02_CHANGELOG.md`、交付预检 | `finishing-a-development-branch` + `verification` + `document-release` |
| **⑩ 归档** | `10_archive/` | 同步 OpenSpec 快照、`01_archive-manifest.json`、阶段复盘归档 | 归档完整可回溯，准备开启 V2 变更 |

---

## 二、Stage ⑥ 实现期垂直切片规划（Vertical Slices）

为避免“前端写一半、后端接不上”的大型工程陷阱，Stage ⑥ 将严格按 **6 个可独立测试运行的垂直切片** 逐个红绿重构交付：

1. **Slice 1 — 底座与数据层（`slogan-core` 基础）**：SQLite Schema（核心表 + 相对路径 `local_roots` + 软删除 + `VACUUM INTO` 备份）、项目管理与方案 A 工程形态模板、文件引用/活性/角色/关系边 CRUD。
2. **Slice 2 — 文件扫描、版本成组与 `_bk` 影子 Git 引擎**：多目录扫描 + 构建缓存忽略规则 + 实时 File Watcher + 自动版本成组/定稿 + `<项目名>_bk` 分层防膨胀 Git 同步 + 活文件待记变更队列与文本 Diff。
3. **Slice 3 — 协同业务域（案头 / 资料库 / 知识库 / 随手记 / 待办 / 通讯录与 IPOP 内网检索）**：6 大业务领域 Rust 持久层与完整单元测试（含防成环文档树、版本快照回滚、Obsidian 导入、全局穿透搜索、私有网段 IPOP 风格内网主机检索）。
4. **Slice 4 — 本地 MCP Server 与安全审计层**：`127.0.0.1` HTTP JSON-RPC 2.0 MCP 服务（`off/read/write`、Bearer Token、写操作审计日志与单步撤销）。
5. **Slice 5 — Tauri 2 桥接与桌面主壳 + 交互式导图画布**：8 大主导航精确排序外壳（待办→项目→导图→工作台→知识库→资料库→通讯录→智能体）、工作台首页、高性能交互式思维导图画布（左右分屏/树状/折叠/隐藏/撤销重做/批注/自由卡片/5 类关系边/专注过滤器）、空格快览抽屉。
6. **Slice 6 — 业务视图闭环与浮动 Agent 小窗**：案头、知识库（LaTeX/Mermaid/代码高亮）、随手记、资料库、待办、通讯录（含 IPOP 风格内网检索面板）、设置（主题/备份/快捷键）以及全局浮动 Agent 控制小窗（API/Ollama + CLI Agent 适配）。

---

## 三、开发阶段严格约束（面向首次大型工程的防踩坑准则）

1. **核心逻辑 100% 下沉至 `slogan-core`**：前端与 Tauri IPC 不写 SQL 和业务规则，确保 80%+ 核心能力可通过毫秒级 `cargo test` 在纯内存/临时目录中验证。
2. **所有测试均在临时沙箱目录运行**：绝不对用户真实工程目录执行写入/破坏性测试。
3. **前后端先定契约再写代码**：Stage ③ 固化 SQLite Schema 与 IPC JSON 契约，Stage ④ 固化 UI 状态与键盘热键契约。
4. **小步提交、证据先于完成**：每个切片结束必须贴出真实命令输出与 `exitCode: 0`，严禁未经实跑宣称“已完成”。
