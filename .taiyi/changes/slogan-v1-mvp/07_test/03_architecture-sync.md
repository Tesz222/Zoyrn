# architecture-sync.md — 架构与设计演进同步记录（Stage ⑦ `taiyi-evolve`）

> 记录 Stage ⑥–⑦ 落地与测试过程中相对 Stage ③/④ 设计的微小增量演进，确保文档与代码 100% 一致：

1. **本地开发/预览端口演进**：由默认 `1420` 调整为 `15173`（规避 Windows Hyper-V/WinNAT 随机保留端口段的 `EACCES` 冲突），已同步 `vite.config.ts`、`playwright.config.ts`、`src-tauri/tauri.conf.json`。
2. **Playwright 浏览器通道**：采用 Windows 系统自带 `msedge`（与 Tauri 2 WebView2 同源 Chromium 内核），既零 200MB 额外浏览器下载、离线可用，又最贴近 Windows 真机 WebView2 渲染表现。
3. **新拟物文本对比度微调**：经 `axe-core` 实测微调 `--color-mint-text`（`#0b5e57`）、`--text-secondary`（`#4b5362`）、`--color-blurple-text`（`#4334c9`）、`--color-coral-text`（`#b41d2b`），并在 `.neu-btn` 上移除 `color` 过渡，确保浅色新拟物与暗色扁平双主题均达到 WCAG 2.1 AA 零违规。
4. **FTS5 CJK 检索回退增强**：`crates/slogan-core/src/search.rs` 在 FTS5 `MATCH` 未命中中文子串时自动回退至 `search_fts` 表 `LIKE` 子串匹配，既保留英文分词高速检索，又保障中文工程词（如“LDO纹波”）100% 命中且 `< 200ms`。
