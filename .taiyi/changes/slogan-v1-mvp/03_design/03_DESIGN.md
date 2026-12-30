# DESIGN.md — Slogan V1 (MVP) 技术架构设计说明书（Stage ③）

> **变更标识**：`slogan-v1-mvp`  
> **数据来源**：[02_design.json](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/03_design/02_design.json) · 上游需求 [03_REQUIREMENT.md](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/02_requirement/03_REQUIREMENT.md)  
> **架构决策记录（ADR）**：[01_adr/](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/03_design/01_adr)（5 篇核心 ADR）  
> **状态**：`approved`（2026-12-30 19:02 获用户无异议确认过关）

---

## 1. 架构方案比选（≥2 方案量化评估）

| 评估维度 | **OPT-A（选定）**：Tauri 2 薄壳 + 纯 Rust `slogan-core` + React/TS | OPT-B：Electron 全 TS 单体 | OPT-C：本地 HTTP 服务 + 外部浏览器 |
| --- | --- | --- | --- |
| 原目录扫描 / SHA-256 / 监听性能 | **极优**（Rust 零拷贝多线程，5,000 文件 `<3s`） | 中（Node 单线程易阻塞主进程） | 极优 |
| 安装包体积与常驻内存 | **轻**（~15MB，复用系统 WebView2/WebKitGTK） | 重（>150MB，自带 Chromium） | 轻，但无桌面集成 |
| 桌面原生体验（拖拽/打开本地文件/快捷键） | **极佳** | 极佳 | 弱（受浏览器沙箱限制） |
| 自动化测试效率（TDD + Playwright） | **极佳**（`slogan-core` 毫秒单测 + 前端 `MockBridge` 秒级 E2E） | 良好 | 良好 |
| V2 `slogan-cli` 复用成本 | **零重复**：直接依赖 `slogan-core` | 需单独打包 Node 运行时 | 可复用 |

---

## 2. 系统总体分层架构

```mermaid
flowchart TD
    subgraph UI["前端界面层 (React 19 + TypeScript + Vite)"]
        NAV["8大主导航: 待办/项目/导图/工作台/知识库/资料库/通讯录/智能体 + 案头/随手记/设置"]
        MM["导图画布 (@xyflow/react + 左右分屏/树布局 + 专注过滤器 + Undo栈)"]
        PREV["空格快览抽屉 (PDF/MD/高清图/代码RTL/Diff)"]
        DOCK["全局浮动 Agent 控制小窗 (上下文胶囊 + 预览应用)"]
        IPC["统一桥接层 src/lib/ipc.ts (TauriBridge / MockBridge)"]
        NAV --> IPC
        MM --> IPC
        PREV --> IPC
        DOCK --> IPC
    end

    subgraph SHELL["桌面薄壳 (src-tauri / Tauri 2)"]
        CMD["Tauri Commands 路由 & 事件推送"]
    end

    subgraph CORE["纯 Rust 领域核心 (crates/slogan-core)"]
        DOM["领域服务: Projects/Files/Mindmap/Todos/Knowledge/Library/Desk/Contacts"]
        WATCH["File Watcher (notify防抖) + 忽略规则引擎"]
        BK["<项目名>_bk 影子 Git 引擎 + 大文件分层 Manifest + 变更队列"]
        LAN["IPOP 风格内网检索器 (RFC1918并发探测 + ARP + 静态OUI)"]
        MCP["本地 HTTP MCP Server (127.0.0.1 + Bearer + 审计撤销)"]
        AG["Agent 适配层 (OpenAI/Ollama HTTP + 白名单CLI)"]
        DB[("SQLite WAL + FTS5 + local_roots 相对路径锚定")]
        DOM --> DB
        WATCH --> BK
        BK --> DB
        LAN --> DB
        MCP --> DOM
        AG --> DOM
    end

    IPC --> CMD --> CORE
    EXT["外部 AI 客户端 (Claude/Codex/Cursor)"] -->|POST 127.0.0.1:37300/mcp| MCP
    WATCH -.->|只读监听 0污染| SRCDIR["用户原工程目录 ABC/"]
    BK -->|Git同步 + Manifest| BKDIR["影子备份仓 ABC_bk/"]
```

---

## 3. 核心数据模型（SQLite 30 表 + 1 张 FTS5 虚表）

### 3.1 关键实体关系图（ER 摘要）

```mermaid
erDiagram
    projects ||--o{ project_roots : "1..N 逻辑根目录"
    project_roots ||--o| local_root_bindings : "按 machine_id 映射本机绝对路径"
    project_roots ||--o{ file_refs : "root_id + POSIX rel_path"
    projects ||--o{ topics : "虚拟主题树"
    file_refs ||--o{ file_topic_links : "多维虚拟引用(不复制文件)"
    topics ||--o{ file_topic_links : "聚合"
    file_refs ||--o{ file_relations : "source_ref_id (5类语义边)"
    file_refs ||--o{ file_relations : "target_ref_id"
    version_groups ||--o{ version_members : "自动/手动版本成组"
    file_refs ||--o{ change_queue : "活文件待记变更"
    file_refs ||--o{ change_logs : "已确认变更 + _bk commit_hash"
    organizations ||--o{ contacts : "单位与联系人"
    contacts ||--o{ lan_scan_hosts : "IPOP内网主机绑定"
```

### 3.2 核心表设计要点（严格覆盖 `FR-01`–`FR-25`）
1. **跨机相对路径防断链（`FR-04`）**：
   - `project_roots(id, project_id, alias, is_primary, ignore_rules_json, created_at, deleted_at)`
   - `local_root_bindings(root_id, machine_id, abs_path, updated_at)` —— 每台电脑独立绑定，库文件跨 Windows/Linux 同步后只需重指本机路径。
   - `file_refs(id, project_id, root_id, rel_path, is_dir, display_alias, lifecycle, role, size, mtime, fingerprint, frozen_fingerprint, frozen_tampered, hidden, sort_order, created_at, updated_at, deleted_at)` —— `rel_path` 强制 POSIX `/` 分隔且禁止 `..`。
2. **方案 A 分类与语义关系（`FR-03`, `FR-06`, `FR-07`）**：
   - `projects(..., code, archetype, domain_packs_json, bk_enabled, bk_root_override, bk_large_file_mb)`
   - `file_relations(id, project_id, source_ref_id, target_ref_id, relation_type, label, color, created_at, updated_at, deleted_at)` —— `CHECK(relation_type IN ('references','produces','verifies','supersedes','resolves'))` 且 `source_ref_id != target_ref_id`。
3. **画布 4 表 + 版本组 + 变更追踪（`FR-05`, `FR-10`, `FR-12`, `FR-13`）**：
   - `canvas_colors` / `canvas_notes` / `canvas_cards` / `canvas_times`（参考并升级 `anxu-rs` 设计）；
   - `version_groups` + `version_members(..., is_final)`；
   - `change_queue(id, project_id, file_ref_id, diff_preview, old_fingerprint, new_fingerprint, size_bytes, is_large_binary, detected_at, status)`；
   - `change_logs(id, project_id, file_ref_id, summary, diff_excerpt, bk_commit_hash, source, created_at)`。
4. **协同业务域与 IPOP 内网通讯录（`FR-14`–`FR-20`, `FR-25`）**：
   - `desk_items`、`library_items` + `project_library`、`knowledge_docs` + `knowledge_versions`、`quick_notes`、`todos`（含 `parent_id`, `file_ref_id`, `remind_at`, `remind_ack`, `remind_snooze`）；
   - `organizations`、`contacts(..., lan_ip, lan_mac, lan_hostname, lan_vendor, last_seen_at)`、`project_contacts`、`lan_scan_hosts`。
5. **智能体审计与全局搜索（`FR-09`, `FR-21`, `FR-22`）**：
   - `mcp_audit_logs(id, actor, tool_name, target_table, target_id, before_json, after_json, status, created_at)`；
   - `search_fts`（FTS5 虚表，由领域写服务同步维护，索引项目/文件/批注/关系/变更/知识库/资料库/待办/随手记/通讯录）。

---

## 4. 关键子系统运行流程设计

### 4.1 `<项目名>_bk` 影子 Git 分层备份与变更捕获流程
1. 用户为项目 `ABC` 开启影子备份（默认目标为原主根目录的父目录，或用户指定的统一备份根目录），后端强制拼装 `ABC_bk` 并校验后缀为 `_bk`、且目标路径不得位于 `ABC/` 内部（防止递归死循环！）。
2. `notify` File Watcher（500ms 防抖）收到事件 → 忽略规则过滤（`.git`/`.gitignore`/EDA 与构建缓存）→ 计算流式 SHA-256。
3. 若文件 `lifecycle = 'frozen'` 且指纹变化 → 置 `frozen_tampered = 1` 触发定稿篡改告警。
4. 若文件 `lifecycle = 'living'` 且指纹变化 → 与 `ABC_bk` 上一版比较生成行级 Diff（大文件跳过文本 Diff 记大小变化）→ 写入 `change_queue` 并通过 Tauri 事件通知前端角标更新。
5. 用户在队列填一句话（或点击小窗 Agent 自动总结并确认）：
   - 文件 `<= bk_large_file_mb`（默认 20MB）：增量拷贝到 `ABC_bk/<root_alias>/<rel_path>` → `git add` → `git commit -m "[Slogan] <summary>"`；
   - 文件 `> bk_large_file_mb`：仅更新 `ABC_bk/.slogan-manifest.json` 的元数据与 SHA-256 指纹 → `git add .slogan-manifest.json` → `git commit`。
   - 写入 `change_logs` 记录 `bk_commit_hash`，并将队列项标记 `committed`。

### 4.2 参照 IPOP 的内网通讯录检索流水线
1. 自动枚举本机私有 IPv4 网卡（`10/8`, `172.16/12`, `192.168/16`）推算默认 `/24` 网段。
2. 用户点击检索后，后端严格校验 CIDR 属于 RFC 1918 且主机数 `<= 1024`（最大 `/22`）。
3. 有界并发（64 并发，单端口 250ms 超时）探测常用端口唤醒主机 ARP → 解析本机 ARP 表（Windows `arp -a` / Linux `/proc/net/arp`）获取 MAC → 离线查内置静态 OUI 厂商表 + 异步反向 DNS 主机名解析 → 推送扫描结果列表。
4. 用户点击“绑定已有联系人”或“新建联系人”，写入 `contacts` 的内网字段并关联项目。

### 4.3 Tauri IPC 契约分组（薄壳命令清单）
| 分组 | 核心命令（示例） | 返回与错误约定 |
| --- | --- | --- |
| `projects` | `project_list/create/update/delete`, `project_add_root`, `project_rebind_local_root`, `project_extract_template`, `project_scan` | 统一 `Result<T, ApiError{code, message}>` |
| `mindmap` | `mindmap_load`, `file_set_meta`, `file_link_topic`, `relation_upsert/delete`, `canvas_color/note/card/time`, `version_auto_group/set_final`, `file_rename` | 变更操作返回轻量 Delta 供 Undo 栈复用 |
| `backup_change` | `bk_init`, `bk_sync_now`, `change_queue_list`, `change_queue_commit`, `change_log_list` | 异步执行避免阻塞 UI 线程 |
| `workspace_modules` | `dashboard_summary`, `todo_*`, `desk_*`, `library_*`, `knowledge_*`, `quick_note_*`, `search_global`, `preview_read_file` | `preview_read_file` 强制 2MB 截断与路径边界校验 |
| `contacts_lan` | `org_*`, `contact_*`, `lan_list_subnets`, `lan_scan_start`, `lan_bind_contact` | 扫描通过流式事件推送进度与结果 |
| `agent_mcp` | `mcp_status/set_mode/set_port/rotate_token/start/stop`, `mcp_audit_list/undo`, `agent_run_action`, `agent_apply_proposal` | 密钥脱敏，写前确认或审计可撤销 |
| `settings` | `settings_get/set`, `settings_backup_db`, `settings_export_all` | `VACUUM INTO` 拒绝覆盖已有文件 |

---

## 5. `ecc/architecture-audit` 工程评审结论

对照架构安全性、可维护性、性能与失败模式完成自审（完整记录见 [04_harness-checks.json](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/03_design/04_harness-checks.json)）：
- **已提前堵死的 4 处高危隐患**：
  1. **防 `_bk` 递归嵌套**：校验备份目标绝对路径不得为原项目目录或其子目录，防止 Watcher 与拷贝形成无限递归。
  2. **防路径穿越（Path Traversal）**：`paths.rs` 强制 `canonicalize` + `starts_with(bound_root)` 双重校验，覆盖所有预览、改名、案头移动与 MCP 读取调用。
  3. **防 Agent CLI 命令注入**：白名单二进制 + `argv` 数组传参，禁止任何 Shell 字符串拼接。
  4. **防前端 E2E 强耦合桌面打包**：通过 `src/lib/ipc.ts` 的 `MockBridge` 与 `slogan-core` 集成测试双轨解耦，确保 Stage ⑦ Playwright E2E 与 `axe-core` 无障碍复验高速稳定执行。

---

## 6. Stage ③ 过关条件（Gate Checklist）
- [x] 5 篇核心 ADR 落盘（[01_adr/](file:///e:/Projects_Hermes/03_Personal_Projects/Slogan/.taiyi/changes/slogan-v1-mvp/03_design/01_adr)）
- [x] ≥2 套架构方案量化比选（OPT-A / OPT-B / OPT-C）与完整 Schema/IPC 设计落盘（`02_design.json` → `03_DESIGN.md`）
- [x] `ecc/architecture-audit` 工程评审打卡通过（`04_harness-checks.json`）
- [x] 阶段 ③ 执行记录文档已生成（`03_design_技术设计阶段记录.md`）
- [x] **用户已审阅无异议过关（`/taiyi:continue` · 2026-12-30 19:02）**：进入 **阶段 ④ `04_ui-design — 交互与无障碍`**。
