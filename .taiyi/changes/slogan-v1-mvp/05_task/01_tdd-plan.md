# Slogan V1 (MVP) TDD 红绿重构实施计划（Stage ⑤ `01_tdd-plan.md`）

> **遵循技能**：`superpowers/writing-plans` + `superpowers/test-driven-development`  
> **铁律（Iron Law）**：**NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST**（配置文件与脚手架除外，所有领域逻辑、路径守卫、`_bk` 影子同步、IPOP 内网检索、MCP 权限撤销、React 交互组件必须严格执行 `RED → Verify RED → GREEN → Verify GREEN → REFACTOR`）。

**Goal:** 通过 6 个垂直切片、18 个原子 TDD 任务（`T-01`–`T-18`），完整实现 Slogan V1（MVP）全部 25 项功能需求（`FR-01`–`FR-25`）、7 项非功能基线（`NFR-01`–`NFR-07`）与新拟物派 UI/WCAG 2.1 AA 契约。

**Architecture:** Cargo Workspace（`crates/slogan-core` 纯 Rust 核心库 + `src-tauri` 薄 IPC 壳）+ React 19 / TypeScript / Vite / `@xyflow/react` / Zustand 前端 + 统一 `src/lib/ipc.ts`（`TauriBridge` + `MockBridge`）。

**Tech Stack:** Rust 1.96 (`rusqlite` bundled+fts5, `notify`, `sha2`, `serde`, `tiny_http`, `ignore`, `uuid`, `chrono`, `thiserror`), Tauri 2, React 19 + TS + Vite, Vitest + Testing Library, Playwright + `@axe-core/playwright`.

---

## Slice 1：工程骨架、SQLite 底座与跨机相对路径锚定（T-01 ~ T-03）

### T-01：Cargo Workspace & Vite/React/TS 测试脚手架初始化
- **类型**：工程脚手架（配置项，直接运行空测试验证工具链）
- **创建文件**：`Cargo.toml`（Workspace）、`crates/slogan-core/Cargo.toml`、`crates/slogan-core/src/lib.rs`、`package.json`、`vite.config.ts`、`vitest.config.ts`、`tsconfig.json`、`playwright.config.ts`
- **验收命令**：
  - `cargo test --workspace` → `exitCode: 0`
  - `pnpm test -- --run` → `exitCode: 0`

### T-02：SQLite 30 表 + FTS5 迁移、`VACUUM INTO` 热备份与 `paths.rs` 防穿越锚定（`FR-04`, `FR-23`, `NFR-05`）
- **RED（先写失败测试）**：`crates/slogan-core/src/paths.rs` & `db.rs` 内测：
  1. `test_normalize_posix_rel_path_rejects_traversal`（断言 `../secret`、`C:\abs`、`\evil` 均返回 `SloganError::PathTraversal`，`sub\file.md` 规范化为 `sub/file.md`）
  2. `test_db_init_creates_tables_and_vacuum_backup_ok`（断言建表、`PRAGMA foreign_keys = 1`、`VACUUM INTO` 拒绝覆盖已有文件、备份文件 `PRAGMA integrity_check == "ok"`）
- **Verify RED**：`cargo test -p slogan-core paths db` → 编译/断言失败
- **GREEN**：实现 `db.rs`（30 表 + `search_fts` + `backup_to`）与 `paths.rs`（POSIX 规范化 + `canonicalize` + `starts_with` 边界校验）
- **Verify GREEN**：`cargo test -p slogan-core paths db` → 全绿

### T-03：项目 CRUD、方案 A 工程形态模板、多目录挂载与跨机重指（`FR-03`, `FR-04`）
- **RED**：`crates/slogan-core/src/projects.rs` 测试：
  1. `test_create_project_with_archetype_and_domain_packs`
  2. `test_extract_template_from_dir_zero_mutation`（对比前后原目录文件列表与 mtime 100% 一致）
  3. `test_rebind_local_root_restores_all_file_refs`（模拟换机改 `local_root_bindings` 后解析 100% 有效）
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core projects`

---

## Slice 2：文件元数据、导图关系、Watcher、`_bk` 影子 Git 与变更队列（T-04 ~ T-07）

### T-04：文件引用、活性/角色、虚拟多维引用、5 类关系边与画布 4 表（`FR-06`, `FR-07`, `FR-08`）
- **RED**：`crates/slogan-core/src/files.rs` & `mindmap.rs` 测试：
  1. `test_multi_topic_virtual_ref_single_physical_file`
  2. `test_five_relation_types_and_self_loop_rejected`
  3. `test_focus_filter_living_frozen_and_upstream_downstream`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core files mindmap`

### T-05：自动版本成组、定稿标定与篡改告警 + 改名分离（`FR-09`, `FR-10`）
- **RED**：`crates/slogan-core/src/versions.rs` 测试：
  1. `test_auto_group_versions_and_mark_final`（`report_v1/v2/final.docx` 自动归组）
  2. `test_frozen_file_tamper_detection_sets_alert`
  3. `test_rename_alias_only_leaves_disk_untouched`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core versions`

### T-06：忽略规则引擎、多目录扫描与 File Watcher 防抖（`FR-11`, `NFR-02`, `NFR-03`）
- **RED**：`crates/slogan-core/src/watcher.rs` 测试：
  1. `test_ignore_rules_skip_target_node_modules_vivado_runs`
  2. `test_scan_5000_files_under_3s_and_zero_source_mutation`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core watcher`

### T-07：`<项目名>_bk` 影子 Git 分层防膨胀备份与活文件待记变更队列（`FR-12`, `FR-13`）
- **RED**：`crates/slogan-core/src/shadow_git.rs` 测试：
  1. `test_bk_enforces_suffix_and_rejects_nested_dir`（强制 `_bk` 后缀，拦截将 `_bk` 建在原项目内部）
  2. `test_tiered_sync_small_file_to_git_large_binary_to_manifest_only`（5KB 文本进 Git 可 diff；超过阈值的模拟大文件不进 `.git` 对象库，仅写入 `.slogan-manifest.json` SHA-256）
  3. `test_living_file_change_queue_diff_and_commit_writes_change_log`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core shadow_git`

---

## Slice 3：协同业务域、FTS5 全局搜索与 IPOP 内网通讯录检索（T-08 ~ T-11）

### T-08：案头收件箱（引用/移动双模式归位）与通用工程参考资料库（`FR-14`, `FR-15`）
- **RED**：`desk.rs`（`place_ref` 不挪动原文件、`place_move` 迁移且防穿越）+ `library.rs`（5 类筛选/生命周期状态/关联项目）
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core desk library`

### T-09：防成环树状 Markdown 知识库、快照回滚、Obsidian 导入与 7 色随手记（`FR-16`, `FR-18`）
- **RED**：`knowledge.rs`（父移子孙拒环、快照保存与回滚、导入本地 MD 目录）+ `quick_notes.rs`（7 色/置顶/一键转待办）
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core knowledge quick_notes`

### T-10：文件绑定待办与 FTS5 全局穿透搜索（`FR-09`, `FR-20`, `NFR-03`）
- **RED**：`todos.rs`（父子待办、关联 `file_ref_id`、`ack`/`snooze`）+ `search.rs`（跨项目/文件/批注/变更/知识库/资料库/待办/通讯录搜索 `<200ms`）
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core todos search`

### T-11：研发通讯录与参照 IPOP 的私有网段内网检索器（`FR-25`, `NFR-05`）
- **RED**：`contacts.rs` + `lan_scan.rs` 测试：
  1. `test_lan_cidr_rejects_public_ip_and_over_22`（拦截 `8.8.8.0/24` 与 `10.0.0.0/16`，放行 `192.168.1.0/24`）
  2. `test_arp_parser_windows_and_linux_and_oui_lookup`
  3. `test_mock_lan_scan_binds_host_to_contact`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core contacts lan_scan`

---

## Slice 4：本地 MCP Server、写审计撤销与浮动小窗适配器（T-12 ~ T-13）

### T-12：Loopback HTTP MCP Server（三档鉴权 + 写审计单步撤销）（`FR-21`, `NFR-05`）
- **RED**：`mcp.rs` 测试：
  1. `test_mcp_rejects_bad_token_401_and_read_mode_write_denied`
  2. `test_mcp_write_creates_audit_log_and_undo_reverts_record`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core mcp`

### T-13：浮动 Agent 小窗上下文装配器与安全双后端（API/Ollama + 白名单 CLI）（`FR-22`, `NFR-01`, `NFR-05`）
- **RED**：`agent_dock.rs` 测试：
  1. `test_context_packager_truncates_diff_and_redacts_secrets`
  2. `test_cli_adapter_rejects_unwhitelisted_binary`
  3. `test_mock_agent_proposal_requires_explicit_apply_with_audit`
- **Verify RED → GREEN → Verify GREEN**：`cargo test -p slogan-core agent_dock`

---

## Slice 5：Tauri 2 薄壳 + 新拟物主壳 + 交互式导图画布 + 空格快览（T-14 ~ T-16）

### T-14：Tauri 2 IPC 薄壳与前端 `ipc.ts`（`TauriBridge` + `MockBridge`）+ 新拟物 Design System（`RS-01`–`RS-06`, `FR-01`, `FR-24`）
- **RED**：Vitest 测试 `src/styles/__tests__/neumorphism.test.tsx` + `src/features/nav/__tests__/Sidebar.test.tsx`（断言精确 8 大主导航顺序 `待办→项目→导图→工作台→知识库→资料库→通讯录→智能体`、不存在“附近同事”与“地图”、侧边栏显隐持久化、新拟物原子组件焦点环与按下翻转状态）
- **Verify RED → GREEN → Verify GREEN**：`pnpm test` + `cargo check --workspace`

### T-15：交互式导图画布（`@xyflow/react` + 左右分屏/树布局 + 专注过滤器 + Undo 栈）（`FR-05`–`FR-08`）
- **RED**：Vitest 测试 `src/features/mindmap/__tests__/layout.test.ts` & `MindmapView.test.tsx`（左右分屏/单侧树纯函数坐标计算、专注过滤器切换、`H` 隐藏与 `Ctrl+Z` 撤销、节点 5 类关系边与定稿篡改告警显示）
- **Verify RED → GREEN → Verify GREEN**：`pnpm test mindmap`

### T-16：空格快览抽屉 + 全局穿透搜索（`Ctrl+F`）+ 活文件待记变更队列抽屉（`FR-09`, `FR-13`, `FR-19`）
- **RED**：Vitest 测试 `QuickPreviewDrawer.test.tsx`（Space 开启 / Esc 归还焦点 / Diff 双栏）、`GlobalSearchModal.test.tsx`、`ChangeQueueDrawer.test.tsx`
- **Verify RED → GREEN → Verify GREEN**：`pnpm test preview search change`

---

## Slice 6：业务视图全闭环、IPOP 内网检索 UI、浮动 Agent 小窗与 E2E/A11y（T-17 ~ T-18）

### T-17：待办 / 项目 / 工作台 / 知识库（KaTeX+Mermaid+RTL）/ 资料库 / 案头 / 随手记 / 通讯录（含 IPOP 内网检索 Tab）/ 设置页面（`FR-02`, `FR-03`, `FR-14`–`FR-18`, `FR-20`, `FR-25`）
- **RED**：各页面关键流 Vitest + Testing Library 组件测试（覆盖 Loading / Empty / Error / Populated 四态、IPOP 公网 CIDR 拦截提示、知识库离线渲染、随手记转待办）
- **Verify RED → GREEN → Verify GREEN**：`pnpm test`

### T-18：智能体管理页 + 右下角浮动 Agent 控制小窗（`Ctrl+J`）+ Playwright E2E 与 `axe-core` 无障碍回归（`FR-21`, `FR-22`, `FR-24`, `NFR-06`）
- **RED**：编写 Playwright E2E 测试套件 `e2e/slogan-core-flows.spec.ts` 与 `e2e/accessibility.spec.ts`（覆盖 8 大导航顺序、项目与导图过滤、待记变更确认、IPOP 检索绑定、Agent 小窗上下文胶囊与预览应用、MCP 审计撤销、`axe-core` 0 critical/serious）
- **Verify RED → GREEN → Verify GREEN**：`npx playwright test` + `cargo test --workspace` + `pnpm test` 全部 `exitCode: 0`
