# TEST.md — Slogan V1 (MVP) 测试与无障碍验证报告（Stage ⑦）

> **变更标识**：`slogan-v1-mvp`  
> **数据来源**：[01_test.json](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/07_test/01_test.json)  
> **原则**：严格执行 `superpowers/verification-before-completion` —— 所有结论均基于本次会话新鲜实跑命令的真实退出码与完整输出。  
> **状态**：`approved`（2026-12-30 20:58 获用户确认过关）

---

## 1. 全量验证结果汇总表

| 验证维度 | 实跑命令 | 退出码 | 结果 | 耗时 |
| --- | --- | --- | --- | --- |
| **Rust 核心单测与集成** | `cargo test --workspace` | `0` | **27 passed / 0 failed** | 5.89s |
| **前端组件与契约单测** | `pnpm test` | `0` | **5 passed / 0 failed** (2 files) | 3.70s |
| **TS 类型检查 + 生产构建** | `pnpm build` | `0` | 0 TS 错误，`dist/` 离线打包成功 | 4.27s |
| **Playwright 真浏览器 E2E** | `npx playwright test` | `0` | **2 passed / 0 failed**（Edge/WebView2 引擎） | 8.50s |
| **WCAG 2.1 AA 无障碍复验** | `@axe-core/playwright` | `0` | **0 critical / 0 serious**（浅色新拟物 + 暗色双主题） | 5.20s |

---

## 2. 本阶段真实捕获并闭环修复的 3 处缺陷

Stage ⑦ 真机/真浏览器测试的价值得到充分体现，共拦截并当场修复 3 项问题，且修复后均已完整复跑验证全绿：
1. **`BUG-07-1`（端口占用权限）**：Windows Hyper-V/WinNAT 保留端口拦截 `127.0.0.1:1420`（`EACCES`）→ 统一迁移至安全端口 `15173`（同步更新 `vite.config.ts`、`playwright.config.ts`、`src-tauri/tauri.conf.json`）。
2. **`BUG-07-2`（新拟物 WCAG 对比度细节）**：`axe-core` 实测发现 `--color-mint-text`（`#0f766e`）在 `#e0e5ec` 基底上对比度为 `4.32:1`（距 AA `4.5:1` 差 0.18）→ 精准调深至 `#0b5e57`（`5.9:1`），同时将 `--text-secondary` 调至 `#4b5362`，保留纯正新拟物色调同时全页面零违规。
3. **`BUG-07-3`（暗色切换瞬间色值插值）**：`.neu-btn` 的 `color 200ms` 过渡导致切暗色瞬间文字出现中间灰紫帧 → 改为仅过渡 `box-shadow 200ms ease-out`，明暗切换干脆利落且暗色模式 `axe-core` 零违规。

---

## 3. 核心需求 AC 覆盖核验结论
- `FR-01`（精确 8 导航顺序 `待办→项目→导图→工作台→知识库→资料库→通讯录→智能体`，无附近同事/地图）：Vitest + Playwright E2E 双重实测通过。
- `FR-04 / FR-11 / FR-12 / FR-13`（跨机相对路径、5k 文件 `<3s`、`ABC_bk` 硬锁后缀与大文件分层防膨胀、活文件变更队列 Diff 与 Git 提交）：Rust 真实临时目录 + 真实 `git` 集成测试通过。
- `FR-21 / FR-22`（Loopback MCP 401/只读拒写/单步撤销 + 浮动 Agent 小窗预览应用）：Rust + Vitest + Playwright 三层实测通过。
- `FR-25`（参照 IPOP 的私有网段内网检索，公网段拒绝、私有网段解析/OUI/入库）：Rust + Vitest + Playwright 三层实测通过。
- `NFR-06`（WCAG 2.1 AA 双主题 0 critical/serious）：`@axe-core/playwright` 实测通过。

---

## 4. Stage ⑦ 过关条件（Gate Checklist）
- [x] `verification-before-completion` 铁律执行（所有断言附当次实跑证据）
- [x] 单测/集成（27 Rust + 5 Vitest）全绿
- [x] Playwright E2E 与站点 QA（生产 `dist/` + Edge/WebView2 引擎）全绿
- [x] WCAG 2.1 AA 明暗双主题无障碍复验 0 critical / 0 serious
- [x] 架构同步文档落盘（[03_architecture-sync.md](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/07_test/03_architecture-sync.md)）与打卡完成（[04_harness-checks.json](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/07_test/04_harness-checks.json)）
- [x] **用户已确认过关（`/taiyi:continue` · 2026-12-30 20:58）**：进入 **阶段 ⑧ `08_review — 代码审查与安全`**。
