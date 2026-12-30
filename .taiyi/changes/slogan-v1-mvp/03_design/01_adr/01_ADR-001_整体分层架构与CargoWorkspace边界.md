# ADR-001：整体分层架构与 Cargo Workspace 边界

- **状态**：Accepted（2026-12-30）
- **关联需求**：`FR-01`–`FR-25`、`NFR-01`、`NFR-04`、`NFR-07`

## 1. 背景（Context）
Slogan 需要交付高性能 Windows/Linux 桌面客户端，同时包含复杂本地文件监听、`_bk` 影子 Git 同步、SQLite 持久化、内网主机检索、本地 MCP Server，且 V2 还需提供伴生命令行 `slogan-cli`。若把业务逻辑直接写在 Tauri Command 或 React 前端，会导致难以单测、前后端边界混乱，且 CLI 无法复用核心逻辑。

## 2. 备选方案比选

| 维度 | 方案 1（选定）：Tauri 2 + `crates/slogan-core` 纯核心库 + 薄 IPC 壳 | 方案 2：所有后端逻辑直接写在 `src-tauri/src/` | 方案 3：本地常驻 HTTP Server + 浏览器打开 |
| --- | --- | --- | --- |
| 核心复用性（V2 CLI / MCP） | **极高**：`slogan-core` 零 Tauri 依赖，CLI/Tauri/测试直接共用 | 差：强耦合 `tauri::State` 与宏 | 高，但缺少原生桌面体验与文件拖拽 |
| 单元测试速度 | **毫秒级**（内存 SQLite + 临时沙箱目录） | 慢且需 Mock Tauri Runtime | 快 |
| 原生能力（拖拽/系统打开/空格预览） | **优秀**：原生窗口、系统文件打开、低内存 | 优秀 | 弱：受浏览器沙箱与跨域限制 |
| 工程复杂度 | 中等，目录清晰 | 初期略省 1 个 Crate，后期极难维护 | 中等，需额外管理进程生命周期 |

## 3. 决策（Decision）
采用 **Cargo Workspace + Vite React/TS 前端** 三层清晰隔离架构：
1. **`crates/slogan-core`**：100% 纯 Rust 领域与基础设施库（SQLite、相对路径解析、扫描与忽略规则、File Watcher、`_bk` 影子 Git 引擎、版本成组、变更队列、IPOP 内网检索器、本地 MCP 协议与审计撤销、Agent 适配器）。零 Tauri 依赖。
2. **`src-tauri`**：极薄桌面壳，仅负责窗口生命周期、Tauri IPC 命令路由（直接委托 `slogan-core`）、系统对话框/打开本地文件与事件推送（`app.emit`）。
3. **`src/`（React 19 + TypeScript + Zustand）**：纯视图、状态缓存、导图渲染与无障碍交互；通过统一 `src/lib/ipc.ts` 抽象层调用 Tauri（并内置 `MockBridge` 供 Vitest 与 Playwright 浏览器 E2E 独立运行！）。

## 4. 后果与风险缓解
- **正面后果**：80%+ 核心业务可在不启动桌面窗口的情况下完成毫秒级 TDD 回归；前端 UI 也可在无 Tauri 编译状态下用 Playwright + Mock/HTTP Bridge 秒级完成 E2E 与 `axe-core` 无障碍验证。
- **代价**：需维护 Rust struct 与 TS interface 的 DTO 对齐（通过在 `src/types/ipc.ts` 与 `crates/slogan-core/src/dto.rs` 保持字段镜像 + 序列化契约测试保障）。
