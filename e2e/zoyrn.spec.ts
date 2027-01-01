import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Zoyrn V1 MVP E2E & WCAG 2.1 AA Accessibility', () => {
  test('verifies exact 8-item primary nav order, mindmap filters, preview, IPOP LAN scan, and Agent dock', async ({ page }) => {
    await page.goto('/');

    // 1. Verify exact 8 primary nav order & absence of 附近同事 / 地图
    const navButtons = page.locator('nav[aria-label="主导航"] button');
    await expect(navButtons).toHaveCount(8);
    const texts = await navButtons.allInnerTexts();
    const cleaned = texts.map((t) => t.replace(/Alt\+\d+/, '').trim());
    expect(cleaned).toEqual(['待办', '项目', '导图', '工作台', '知识库', '资料库', '通讯录', '智能体']);

    // Verify sidebar collapse to icon-only rail (56px) and expand back
    await page.getByTestId('sidebar-collapse-btn').click();
    await expect(page.getByTestId('app-sidebar')).toHaveAttribute('data-collapsed', 'true');
    const collapsedBox = await page.getByTestId('app-sidebar').boundingBox();
    expect(collapsedBox?.width).toBeLessThanOrEqual(60);
    await page.getByTestId('sidebar-collapse-btn').click();
    await expect(page.getByTestId('app-sidebar')).toHaveAttribute('data-collapsed', 'false');

    // 2. Navigate to 导图 (Mindmap), verify real ReactFlow canvas, layout, group-by, FS controls & preview
    await page.getByTestId('nav-mindmap').click();
    await expect(page.getByTestId('mindmap-canvas')).toBeVisible();
    await expect(page.getByTestId('mindmap-root-node')).toBeVisible();
    await page.getByTestId('layout-right-tree').click();
    await page.getByTestId('group-by-role').click();
    await page.getByTestId('group-by-directory').click();
    await page.getByTestId('focus-filter-living').click();
    await page.getByTestId('focus-filter-all').click();
    await page.getByTestId('mindmap-node-f-3').click();
    await page.getByTestId('btn-open-preview').click();
    await expect(page.getByTestId('quick-preview-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('quick-preview-drawer')).toBeHidden();

    // Verify fixed 7-tier standard skeleton, legacy bucket, subfolder creation + frozen baseline lock guard
    await expect(page.getByTestId('mindmap-legacy-bucket')).toBeVisible();
    await page.getByTestId('btn-new-folder').click();
    await page.getByTestId('fs-create-parent-select').selectOption('03_Design');
    await page.getByTestId('fs-create-name-input').fill('fpga_rtl');
    await page.getByTestId('fs-create-submit-btn').click();
    await expect(page.getByText('03_Design/fpga_rtl').first()).toBeVisible();

    await page.getByTestId('mindmap-node-f-1').click();
    await page.getByTestId('fs-delete-btn').click();
    await page.getByTestId('fs-delete-confirm-btn').click();
    await expect(page.getByTestId('fs-error-banner')).toContainText('定稿基线');

    // Verify opt-in [[wikilink]] & AI document relation discovery drawer
    await page.getByTestId('btn-discover-relations').click();
    await expect(page.getByTestId('relation-discovery-panel')).toBeVisible();
    await expect(page.getByTestId('btn-scan-ai-relations')).toBeDisabled();
    await page.getByTestId('btn-scan-wikilinks').click();
    await expect(page.getByTestId('btn-accept-proposals')).toBeVisible();
    await page.getByTestId('ai-link-optin-checkbox').check();
    await page.getByTestId('btn-scan-ai-relations').click();
    await page.getByTestId('btn-accept-proposals').click();
    await page.getByTestId('btn-discover-relations').click();

    // Verify Mindmap right-click context menu & _bk sync
    await page.getByTestId('mindmap-root-node').click({ button: 'right' });
    await expect(page.getByTestId('mindmap-context-menu')).toBeVisible();
    await page.getByTestId('mindmap-sync-bk').click();

    // 3. Open Floating Agent Dock without leaving Mindmap, generate & apply proposal, then collapse it
    await page.getByTestId('agent-dock-fab').click();
    await expect(page.getByTestId('agent-dock-panel')).toBeVisible();
    await page.getByTestId('agent-summarize-btn').click();
    await expect(page.getByTestId('agent-proposal-card')).toBeVisible();
    await page.getByTestId('agent-apply-btn').click();
    await expect(page.getByTestId('agent-proposal-card')).toBeHidden();
    await page.keyboard.press('Control+j');
    await expect(page.getByTestId('agent-dock-panel')).toBeHidden();

    // 4. Navigate to 通讯录 -> IPOP Chat + File Filing + Corporate 129.168.x.x LAN scan + Network Tools
    await page.getByTestId('nav-contacts').click();
    await expect(page.getByTestId('lan-chat-panel')).toBeVisible();
    await page.getByTestId('lan-chat-input').fill('E2E测试内网消息');
    await page.getByTestId('lan-chat-send-btn').click();
    await expect(page.getByText('E2E测试内网消息')).toBeVisible();
    await page.getByTestId('lan-file-to-proj-lm-2').click();
    await expect(page.getByTestId('lan-file-placed-lm-2')).toContainText('05_Test_Verify/revb_clock_jitter.csv');

    await page.getByTestId('contacts-tab-lan').click();
    await page.getByTestId('lan-cidr-input').fill('8.8.8.0/24');
    await page.getByTestId('lan-scan-start-btn').click();
    await expect(page.getByTestId('lan-scan-error')).toBeVisible();

    await page.getByTestId('lan-allow-custom-toggle').check();
    await page.getByTestId('lan-cidr-input').fill('129.168.10.0/24');
    await page.getByTestId('lan-scan-start-btn').click();
    await expect(page.getByTestId('lan-host-129.168.10.88')).toBeVisible();

    await page.getByTestId('contacts-tab-tools').click();
    await page.getByTestId('ipop-diag-run-btn').click();
    await expect(page.getByTestId('ipop-diag-result')).toContainText('在线可达');

    // 5. Navigate to 智能体 -> switch MCP mode & undo audit log
    await page.getByTestId('nav-agent').click();
    await page.getByTestId('mcp-mode-write').click();
    await page.getByTestId('undo-audit-aud-1').click();
    await expect(page.getByTestId('undo-audit-aud-1')).toBeHidden();
  });

  test('passes WCAG 2.1 AA accessibility checks (0 critical / 0 serious) in light neumorphism and dark theme', async ({ page }) => {
    await page.goto('/');
    for (const testId of ['nav-todos', 'nav-projects', 'nav-mindmap', 'nav-workbench', 'nav-contacts', 'nav-agent']) {
      await page.getByTestId(testId).click();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(blocking, `WCAG violations on ${testId}: ${JSON.stringify(blocking)}`).toEqual([]);
    }

    // Verify Dark Matte-Flat Theme also has 0 critical/serious violations
    await page.getByTestId('theme-toggle-btn').click();
    const darkResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    const darkBlocking = darkResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    expect(darkBlocking, `Dark theme WCAG violations: ${JSON.stringify(darkBlocking)}`).toEqual([]);
  });
});
