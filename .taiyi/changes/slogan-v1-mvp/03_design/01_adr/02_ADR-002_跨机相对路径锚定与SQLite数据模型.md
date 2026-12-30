# ADR-002：SQLite 数据模型、方案 A 正交分类与跨机相对路径锚定

- **状态**：Accepted（2026-12-30）
- **关联需求**：`FR-03`、`FR-04`、`FR-06`、`FR-07`、`FR-09`、`FR-15`、`FR-16`、`FR-23`、`NFR-02`、`NFR-04`

## 1. 背景（Context）
原版案序（及 `anxu-rs`）在 `file_refs.path` 中直接存储本机绝对路径（如 `E:\Proj\a.dwg`），在 Windows ↔ Linux 或跨盘符同步后必然全图断链。此外，Slogan 需服务全工种研发工程师（方案 A），必须原生支持“文件活性、通用角色、语义关系边、变更队列”，而非建筑/规划行业专属表。

## 2. 备选方案比选

| 维度 | 方案 1（选定）：SQLite (bundled) + `local_roots` 相对路径锚定 + FTS5 | 方案 2：沿用 `anxu-rs` 原表与绝对路径 | 方案 3：JSON/Markdown 文件存储（类似 Obsidian） |
| --- | --- | --- | --- |
| 跨机/跨系统零断链 | **100% 解决**：库内仅存 `root_id + POSIX rel_path` | 差：换盘或换 Linux 全红断链 | 需自研索引，易不一致 |
| 全局穿透搜索性能 (`<200ms`) | **极优**：SQLite FTS5 统一倒排索引 | 中等：`LIKE '%x%'` 全表扫描 | 差：万级文件需内存全扫 |
| 原子性与热备份 | **极优**：WAL + `VACUUM INTO` 单文件热备 | 优秀 | 差：多文件并发易半写损坏 |
| 研发领域契合度 | **高**：原生建表覆盖活性/关系边/变更队列/内网主机 | 差：残留局审/经纬度等历史包袱 | 中等 |

## 3. 决策（Decision）
1. **引擎与惯例**：`rusqlite`（`bundled` + `fts5` 特性），开启 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`；统一 UUID v4 文本主键、ISO-8601 UTC 时间戳、`deleted_at` 软删除。
2. **跨机零断链硬约束**：
   - `project_roots`（逻辑根目录表，随数据库同步：`id, project_id, alias, is_primary`）；
   - `local_root_bindings`（本机物理路径绑定表，带 `machine_id`，不同电脑各自绑定 `root_id -> 本地绝对路径`）；
   - `file_refs` 仅存 `(root_id, rel_path)`，写入前强制规范化为 POSIX `/` 分隔、去除前导 `./` 并拦截任何 `..` 路径穿越片段。
3. **方案 A 通用研发核心表**：
   - `projects`（含 `code`、`archetype`、`domain_packs_json`、`bk_enabled`、`bk_root_override`、`bk_large_file_mb`）；
   - `file_refs`（含 `lifecycle IN ('living','record','frozen')`、`role`、`display_alias`、`fingerprint`、`frozen_fingerprint`、`frozen_tampered`）；
   - `file_relations`（`source_ref_id`, `target_ref_id`, `relation_type IN ('references','produces','verifies','supersedes','resolves')`, `label`）；
   - `change_queue` + `change_logs`（活文件待记变更队列与已确认变更历史，关联 `_bk` Commit Hash）；
   - `search_fts`（SQLite FTS5 虚拟表，聚合项目、文件、批注、关系、变更说明、知识库、资料库、待办、随手记、通讯录，保证 `<200ms` 穿透检索）。

## 4. 后果与风险缓解
- **正面后果**：数据库天然跨 Windows/Linux 无损迁移；原目录零污染；搜索毫秒级响应。
- **风险缓解**：迁移脚本内置 `schema_migrations` 版本表，确保未来 V2/V3 新增评审/ECO/交付表平滑向前升级。
