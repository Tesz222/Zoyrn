# ADR-003：`<项目名>_bk` 影子 Git 备份仓与大文件分层防膨胀引擎

- **状态**：Accepted（2026-12-30）
- **关联需求**：`FR-11`、`FR-12`、`FR-13`、`NFR-02`、`NFR-04`

## 1. 背景（Context）
用户核心痛点是“不污染原工程目录 `ABC/`，但要能自动追踪每个活文件每次更新了什么，并在同级或自定义备份根目录下维护 `ABC_bk` Git 仓（`_bk` 后缀写死）”。同时，硬件与科研工程常含数十 MB 至 GB 级大二进制（仿真波形、Bitstream、模型、缓存），若全部进 Git 会导致 `.git` 迅速爆盘。

## 2. 备选方案比选

| 维度 | 方案 1（选定）：调用系统 `git` CLI + 分层同步清单（`.slogan-manifest.json`） | 方案 2：内嵌 `git2` (libgit2 C 绑定) | 方案 3：全量文件无脑入 Git + Git LFS |
| --- | --- | --- | --- |
| Windows/Linux 构建稳定性 | **极高**：零 C/OpenSSL/libssh2 交叉编译痛点 | 低：Windows MSVC 下 `libgit2-sys` 编译慢且易出错 | 依赖外部 LFS 初始化，易断指针 |
| 防大二进制爆盘 | **彻底解决**：超阈值大文件只记指纹与元信息，不进 `.git` 对象库 | 仍需自写分层逻辑 | 差：LFS 本地缓存同样占满磁盘 |
| 原目录零污染 | **100% 保证**：所有 `.git` 与 manifest 只存在 `ABC_bk/` | 100% 保证 | 100% 保证 |
| 用户生态兼容性 | **极佳**：`ABC_bk` 就是标准 Git 仓，V2 可直接 `git remote add` 推云端/内网 Git | 一致 | 需服务端支持 LFS |

## 3. 决策（Decision）
1. **目录与命名硬锁**：
   - 目标路径规则：`backup_base_dir / format!("{}_bk", sanitize_project_dir_name(project_name))`。
   - 无论用户是否修改 `backup_base_dir`（默认原项目主根目录的父目录），后端强制拼接并校验 `_bk` 后缀，绝不允许覆盖或污染原目录 `ABC/`。
2. **分层防膨胀同步算法**：
   - **层 0（忽略层）**：命中项目忽略规则（`.git`、`.gitignore`、`node_modules`、`target`、`*.runs`、`*.cache`、`History`、`__pycache__`、`*.tmp`）的文件完全跳过。
   - **层 1（Git 历史追踪层）**：文件大小 `<= bk_large_file_mb`（默认 `20 MB`）且非忽略文件 → 增量同步到 `ABC_bk/<root_alias>/<rel_path>`，通过系统 `git` 执行 `add` / `diff` / `commit`（支持中文路径 `core.quotepath=false`）。
   - **层 2（大文件指纹清单层）**：文件大小 `> bk_large_file_mb`（除非在白名单）→ 不复制二进制本体进 `.git`，而是流式计算 `SHA-256`，更新 `ABC_bk/.slogan-manifest.json`（记录 `rel_path`、`size`、`mtime`、`sha256`、`last_change_note`）并仅提交该轻量 JSON。
3. **活文件变更队列联动**：
   - `notify` Watcher（500ms 防抖）捕获 `living` 文件修改 → 自动调用 `git diff --no-index`（对比 `ABC_bk` 上一版与当前原文件）生成文本 Diff 预览 → 写入 `change_queue`。
   - 用户填写一句话说明（或经 Agent 小窗生成并确认）后，执行层 1/层 2 同步并 `git commit -m "[Slogan] <summary>"`，将返回的 Commit Hash 写回 `change_logs`。

## 4. 失败模式与容错
- 若目标机器未安装 `git`：启动时检测并提示，降级为纯元数据 + `.slogan-manifest.json` 快照模式而不崩溃。
- 若多个文件同时保存：通过每项目单线程序列化队列（Mutex/Channel）防止 `.git/index.lock` 并发冲突。
