# TASK.md — Slogan V1 (MVP) 任务切片清单（Stage ⑤）

> **变更标识**：`slogan-v1-mvp`  
> **数据来源**：[02_task.json](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/05_task/02_task.json) · TDD 细则 [01_tdd-plan.md](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/05_task/01_tdd-plan.md)  
> **覆盖校验**：`FR-01`–`FR-25`（25/25 = 100%）· `NFR-01`–`NFR-07`（7/7 = 100%）· `RS-01`–`RS-06`（6/6 = 100%）  
> **状态**：`approved`（2026-12-30 19:07 获用户通过，正式进入 Stage ⑥ TDD 实现）

---

## 1. 任务依赖拓扑（6 个垂直切片 · 18 个 TDD 原子任务）

```mermaid
flowchart LR
    T01["T-01 脚手架"] --> T02["T-02 DB+Paths"] --> T03["T-03 Projects"]
    T03 --> T04["T-04 Files+Mindmap"]
    T04 --> T05["T-05 Versions"]
    T04 --> T06["T-06 Watcher"] --> T07["T-07 _bk+变更队列"]
    T03 --> T08["T-08 Desk+Library"]
    T02 --> T09["T-09 KB+Notes"]
    T04 & T08 & T09 --> T10["T-10 Todos+FTS5"]
    T03 --> T11["T-11 Contacts+IPOP"]
    T10 & T11 --> T12["T-12 MCP+审计撤销"]
    T07 & T12 --> T13["T-13 Agent小窗后端"]
    T12 & T13 --> T14["T-14 Tauri壳+新拟物+8导航"]
    T14 --> T15["T-15 导图画布"] --> T16["T-16 预览+搜索+队列"]
    T14 --> T17["T-17 其余全业务页面"]
    T16 & T17 --> T18["T-18 智能体UI+浮动小窗+E2E/A11y"]
```

---

## 2. 完整任务明细表（T-01 ~ T-18）

| 任务 | 切片 | 任务内容 | 前置 | 覆盖需求 | 必跑验收命令 |
| --- | --- | --- | --- | --- | --- |
| `T-01` | S1 | Cargo Workspace 与 Vite/React/TS/Vitest/Playwright 脚手架 | — | `NFR-07` | `cargo test --workspace` & `pnpm test -- --run` |
| `T-02` | S1 | SQLite 30表+FTS5、`VACUUM INTO` 热备与 `paths.rs` 防穿越锚定 | T-01 | `FR-04/23`, `NFR-05` | `cargo test -p slogan-core paths db` |
| `T-03` | S1 | 项目 CRUD、方案 A 形态模板、多目录挂载与跨机重指 | T-02 | `FR-03/04`, `NFR-02` | `cargo test -p slogan-core projects` |
| `T-04` | S2 | 文件活性/角色、虚拟多维引用、5 类关系边与画布 4 表 | T-03 | `FR-06/07/08` | `cargo test -p slogan-core files mindmap` |
| `T-05` | S2 | 自动版本成组、定稿标定篡改告警与别名/物理改名分离 | T-04 | `FR-09/10` | `cargo test -p slogan-core versions` |
| `T-06` | S2 | 工程忽略规则、5,000 文件高速扫描与 File Watcher 防抖 | T-04 | `FR-11`, `NFR-02/03` | `cargo test -p slogan-core watcher` |
| `T-07` | S2 | `<项目名>_bk` 影子 Git 分层防膨胀引擎与活文件待记变更队列 | T-06 | `FR-12/13`, `NFR-04` | `cargo test -p slogan-core shadow_git` |
| `T-08` | S3 | 案头收件箱（引用/移动双模式）与通用工程参考资料库 | T-03 | `FR-14/15` | `cargo test -p slogan-core desk library` |
| `T-09` | S3 | 防成环树状知识库、快照回滚、Obsidian 导入与 7 色随手记 | T-02 | `FR-16/18` | `cargo test -p slogan-core knowledge quick_notes` |
| `T-10` | S3 | 文件绑定待办、父子拆解与 FTS5 全局穿透搜索（`<200ms`） | T-04/08/09 | `FR-09/20`, `NFR-03` | `cargo test -p slogan-core todos search` |
| `T-11` | S3 | 研发通讯录与参照 IPOP 的私有网段内网主机检索器 | T-03 | `FR-25`, `NFR-05` | `cargo test -p slogan-core contacts lan_scan` |
| `T-12` | S4 | `127.0.0.1` HTTP MCP Server（三档权限/Bearer/写审计撤销） | T-10/11 | `FR-21`, `NFR-05` | `cargo test -p slogan-core mcp` |
| `T-13` | S4 | Agent 小窗上下文装配器与安全双后端（API/Ollama + 白名单 CLI） | T-07/12 | `FR-22`, `NFR-01/05` | `cargo test -p slogan-core agent_dock` |
| `T-14` | S5 | Tauri 2 IPC 薄壳、`ipc.ts` Bridge、新拟物 Design System 与 8 大导航外壳 | T-12/13 | `FR-01/24`, `RS-01..05` | `pnpm test -- --run` & `cargo check --workspace` |
| `T-15` | S5 | 交互式导图画布（`@xyflow/react` + 左右分屏/树布局 + 专注过滤 + Undo 栈） | T-14 | `FR-05..08`, `RS-04/05` | `pnpm test -- --run mindmap` |
| `T-16` | S5 | 空格快览抽屉、全局穿透搜索（`Ctrl+F`）与活文件待记变更队列抽屉 | T-15 | `FR-09/13/19`, `RS-06` | `pnpm test -- --run preview search change` |
| `T-17` | S6 | 待办/项目/工作台/知识库(KaTeX+Mermaid+RTL)/资料库/案头/随手记/通讯录(IPOP)/设置页 | T-14 | `FR-02/03/14..18/20/25` | `pnpm test -- --run` |
| `T-18` | S6 | 智能体页、右下角浮动 Agent 小窗（`Ctrl+J`）与 Playwright E2E + `axe-core` 无障碍回归 | T-16/17 | `FR-21/22/24`, `NFR-06`, `RS-06` | `npx playwright test` |

---

## 3. 并行提速窗口（Stage ⑥ 可派发并行实现）
- 后端完成 `T-03` 后，`(T-04→T-07)`、`(T-08)`、`(T-09)`、`(T-11)` 彼此无文件冲突，可高效推进；
- 前端完成 `T-14` 新拟物组件库与主壳后，`(T-15→T-16)` 与 `(T-17)` 可并行开发，最后汇合 `T-18`。

---

## 4. Stage ⑤ 过关条件（Gate Checklist）
- [x] 红绿重构 TDD 计划落盘（`01_tdd-plan.md`）
- [x] 18 个原子任务 DAG 与需求 100% 覆盖落盘（`02_task.json` → `03_TASK.md`）
- [x] `superpowers/writing-plans` + `superpowers/test-driven-development` 双打卡通过（`04_harness-checks.json`）
- [x] 阶段 ⑤ 执行实录已生成（`05_task_任务切片阶段记录.md`）
- [x] **用户已通过（`/taiyi:continue` · 2026-12-30 19:07）**：正式进入 **阶段 ⑥ `06_dev — TDD 实现`**。
