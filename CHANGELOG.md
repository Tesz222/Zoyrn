# Changelog

All notable changes to **Slogan** will be documented in this file.

## [0.1.0] - 2026-12-30 (V1 MVP)

### ✨ New Features
- **8 大一级主导航与新拟物派工作台**：按 `待办 → 项目 → 导图 → 工作台 → 知识库 → 资料库 → 通讯录 → 智能体` 精确排序呈现，默认采用 `#e0e5ec` 新拟物派光影材质，支持一键切换低噪扁平暗色模式。
- **无侵入工程导图画布（`导图`）**：支持左右分屏/单侧树状切换、专注过滤器（活文件/定稿/近 7 天/上下游关系链）、5 类跨节点语义关系边、节点隐藏（`H`）与撤销重做（`Ctrl+Z/Y`）。
- **`<项目名>_bk` 影子 Git 分层防膨胀备份**：原工程目录零污染；默认 `<=20MB` 文本/中小文件进 Git 追踪 Diff，大二进制仅写入 `.slogan-manifest.json` 记录 SHA-256 指纹；活文件变更自动进入「待记变更队列」并联动 `_bk` 提交。
- **跨机零断链路径锚定**：SQLite 内强制存储 `root_id + POSIX 相对路径`，支持 Windows 与 Linux 跨机重指本机目录。
- **通讯录内网检索（参照 IPOP）**：内置仅限 RFC 1918 私有网段（上限 `/22`）的无特权主机检索、Win/Linux ARP 解析与 OUI 厂商识别，支持一键录入通讯录。
- **双向智能体（本地 MCP + 浮动控制小窗）**：`127.0.0.1` HTTP MCP Server（`off/read/write`、Bearer Token、审计单步撤销）与全局右下角浮动 Agent 小窗（`Ctrl+J`，上下文胶囊 + 预览应用）。
- **离线科研知识库、通用参考资料库、案头收件箱、随手记与空格快览**：内置本地 KaTeX 公式、RTL/代码语法高亮、版本快照回滚、FTS5 全局穿透搜索（`Ctrl+F`）与 `VACUUM INTO` 一键热备份。

### 🔒 Security & Accessibility
- **知识库 Markdown XSS 防护（`SEC-08-1`）**：新增 `sanitizeRenderedHtml` 与 `escapeHtml` 严格净化外部导入 Markdown/Mermaid 渲染输出。
- **WCAG 2.1 AA 双主题达标**：通过 `@axe-core/playwright` 全流程实测（浅色新拟物与暗色扁平双主题均 0 Critical / 0 Serious 违规）。
- **安全边界加固**：Path Traversal 双重校验、`_bk` 嵌套目录拦截、Agent CLI 显式白名单无 Shell 拼接。
