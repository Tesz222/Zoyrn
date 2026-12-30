# ui-restyle-tasks.md — Slogan 视觉实现与样式精细化清单（Stage ④ `taiyi-restyle`）

> 供 **Stage ⑥ `06_dev`** 实现前端界面时逐项落地，并在 **Stage ⑦ `07_test`** 复验。

- [ ] **RS-01**：建立 `src/styles/tokens.css`，严格落地新拟物派 CSS 变量（`--color-base: #e0e5ec`、`--color-shadow-grey: #b8bcc2`、`--color-highlight: #ffffff`、`--color-blurple: #6d5dfc`、`--color-coral: #ff6b6b`、`--color-mint: #4ecdc4` + WCAG AA 文本色 `#3d4451`/`#5c6473`/`#4f3fd9`/`#c82333`/`#0f766e`），暗色模式切为无泥灰阴影的扁平深色主题。
- [ ] **RS-02**：封装 4 大新拟物核心基础原子组件：`<RaisedButton>`（16px 圆角、外阴影→hover 减半→active inset 翻转）、`<RecessedInput>`（inset 凹陷 + focus 紫罗兰 30% 阴影）、`<SoftCard>`（24px 圆角、无描边、≥24–32px 间距防阴影污染）与 `<SoftToggle>`（凹陷轨道 + 凸起 24px 旋钮）。
- [ ] **RS-03**：为项目编号、文件大小、时间戳、IP、MAC、版本号统一应用 `font-variant-numeric: tabular-nums` 与等宽字体类 `.font-mono-tech`；字重严格 ≤ 600。
- [ ] **RS-04**：封装通用语义徽标组件 `<LifecycleBadge>`（`living` / `record` / `frozen` / `tampered`）与 `<RelationEdgeLabel>`（5 类关系边），强制「图标 + 文本 + 语义色」三重编码。
- [ ] **RS-05**：实现 `@xyflow/react` 导图新拟物节点卡片（`#e0e5ec` 基底 + 柔和外阴影、选中态紫罗兰凹陷/高光轮廓、专注过滤器非匹配节点降暗、折叠计数胶囊）。
- [ ] **RS-06**：实现全局四态基础组件 `<LoadingSkeleton>`、`<EmptyState>`、`<ErrorBanner>`、Blurple `3px offset` `:focus-visible` 规则 + `@media (prefers-reduced-motion: reduce)` 规则，以及右下角浮动 `<AgentDock>` 与 `<QuickPreviewDrawer>`。
