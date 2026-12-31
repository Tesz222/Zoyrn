# 03_evolution-roadmap.md — Slogan 架构演进蓝图（V2 / V3 衔接指南）

> 供下一轮立项（如 `slogan-v2-pro`）直接作为 Stage ① `01_CONTEXT.md` 的输入基线。

## V2（P1 核心增强候选变更：`slogan-v2-pro`）
1. **桌面原生全量接通**：在 `src-tauri/` 补全 Tauri 2 Rust IPC 绑定与系统原生目录选择器、后台 `notify` 实时事件推送与 Windows/Linux 桌面安装包（NSIS / AppImage）。
2. **多视图与组合基线**：导图支持表格/时间线/看板多视图切换；支持并行活跃多变体（Active Variants）、组合基线快照与轻量现场状态贴纸。
3. **工程深度工具**：CSV 波形快速绘图、两版 BOM 智能 Diff、门禁评审与 ECO 台账、交付打包与自动化预检（查草稿/EOL/废止规范/补发提醒）、自动周报导出。
4. **开放同步与 CLI**：用户自接 WebDAV 与外部 Git Remote（直接复用现有 `<项目名>_bk` 标准 Git 仓）、`slogan-cli` 伴生命令行、KaTeX 升级至 `>=0.18.2`（清理 `DEP-08-1`）与 Vite `manualChunks` 拆包优化（清理 `PERF-08-1`）。

## V3（P2 专业扩展候选变更：`slogan-v3-lab`）
- **开放式自定义主题引擎与规范（Open Theme Specification）**：
  - **默认基准**：继续以 **Notion 极简米纸风**（`#f7f6f3` / `#ffffff` / `#37352f` / `1px #e9e7e4` / `4px`）作为默认内置主题；
  - **全量视觉重改能力**：定义标准化开放主题包规范（`theme.manifest.json` + CSS Design Token 协议 + 可选组件布局密度/动效开关），允许用户与社区导入、编辑、一键切换全量 UI 视觉体系（配色、纸面质感、字体族、圆角、投影、导图连线与节点外观等）；
  - **核心条目不可篡改护栏（Core Guardrails）**：主题包在加载前须通过静态契约校验，**禁止任何主题隐藏、移除或弱化核心功能与安全条目**——包括：8 大主导航结构契约、定稿基线锁（🔒）与篡改告警可见性、移入系统回收站二次确认弹窗、MCP 权限模式与审计撤销入口、以及最低 WCAG 2.1 AA 对比度兜底校验。
- Gerber / PCB 图层与 3D（STEP/STL）轻量预览、VCD 仿真波形查看、非 Git 二进制副本回滚、基于规则/Agent 的案头自动归位建议、仪器/样机工位台账。
