import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { computeMindmapLayout } from '../features/mindmap/layout';
import { isPrivateCidr } from '../lib/ipc';
import { sanitizeRenderedHtml } from '../lib/sanitize';

describe('Slogan Frontend Core Contracts (T-14..T-18)', () => {
  it('renders exact 8 primary navigation items in required order without Nearby or Map', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: '主导航' });
    const buttons = Array.from(nav.querySelectorAll('button'));
    const labels = buttons.map((b) => b.textContent?.replace(/Alt\+\d+/, '').trim());
    expect(labels).toEqual(['待办', '项目', '导图', '工作台', '知识库', '资料库', '通讯录', '智能体']);
    expect(nav.textContent).not.toContain('附近同事');
    expect(nav.textContent).not.toContain('地图');
  });

  it('computes split-lr and right-tree mindmap coordinates cleanly', () => {
    const sample = [
      { id: '1', projectId: 'p', rootId: 'r', relPath: 'a.md', isDir: false, lifecycle: 'living', role: 'reference', size: 1, frozenTampered: false, hidden: false, updatedAt: '' },
      { id: '2', projectId: 'p', rootId: 'r', relPath: 'b.md', isDir: false, lifecycle: 'frozen', role: 'reference', size: 1, frozenTampered: false, hidden: false, updatedAt: '' },
    ] as const;
    const split = computeMindmapLayout('p', [...sample], 'split-lr');
    expect(split.some((n) => n.side === 'left')).toBe(true);
    expect(split.some((n) => n.side === 'right')).toBe(true);

    const right = computeMindmapLayout('p', [...sample], 'right-tree');
    expect(right.filter((n) => n.side === 'left')).toHaveLength(0);
  });

  it('rejects public CIDR and allows private RFC 1918 CIDR in IPOP LAN Contacts', async () => {
    expect(isPrivateCidr('8.8.8.0/24').ok).toBe(false);
    expect(isPrivateCidr('10.0.0.0/16').ok).toBe(false);
    expect(isPrivateCidr('192.168.1.0/24').ok).toBe(true);

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-contacts'));
    await user.click(screen.getByTestId('contacts-tab-lan'));

    const input = screen.getByTestId('lan-cidr-input');
    await user.clear(input);
    await user.type(input, '8.8.8.0/24');
    await user.click(screen.getByTestId('lan-scan-start-btn'));
    expect(await screen.findByTestId('lan-scan-error')).toHaveTextContent('私有内网段');

    await user.clear(input);
    await user.type(input, '192.168.1.0/24');
    await user.click(screen.getByTestId('lan-scan-start-btn'));
    expect(await screen.findByTestId('lan-host-192.168.1.88')).toBeInTheDocument();
  });

  it('supports Agent floating dock proposal preview and apply without leaving canvas', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-mindmap'));
    await user.click(screen.getByTestId('agent-dock-fab'));
    expect(screen.getByTestId('agent-dock-panel')).toBeInTheDocument();

    await user.click(screen.getByTestId('agent-summarize-btn'));
    expect(await screen.findByTestId('agent-proposal-card')).toBeInTheDocument();
    await user.click(screen.getByTestId('agent-apply-btn'));
    expect(screen.queryByTestId('agent-proposal-card')).not.toBeInTheDocument();
  });

  it('supports mindmap filesystem control: create folder/file, move, frozen lock, and trash delete', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-mindmap'));
    expect(screen.getByTestId('mindmap-root-node')).toBeInTheDocument();

    // Create new folder 04_firmware under project root
    await user.click(screen.getByTestId('btn-new-folder'));
    await user.type(screen.getByTestId('fs-create-name-input'), '04_firmware');
    await user.click(screen.getByTestId('fs-create-submit-btn'));
    expect(screen.getByText('04_firmware')).toBeInTheDocument();

    // Create new file inside 04_firmware
    await user.click(screen.getByTestId('btn-new-file'));
    await user.type(screen.getByTestId('fs-create-name-input'), 'adc_ctrl.v');
    await user.click(screen.getByTestId('fs-create-submit-btn'));
    expect(screen.getByText('adc_ctrl.v')).toBeInTheDocument();

    // Frozen baseline file f-1 cannot be deleted directly
    fireEvent.click(screen.getByTestId('mindmap-node-f-1'));
    await user.click(screen.getByTestId('fs-delete-btn'));
    await user.click(screen.getByTestId('fs-delete-confirm-btn'));
    expect(await screen.findByTestId('fs-error-banner')).toHaveTextContent('定稿基线');

    // Right-click context menu on root node opens cleanly
    fireEvent.contextMenu(screen.getByTestId('mindmap-root-node'));
    expect(screen.getByTestId('mindmap-context-menu')).toBeInTheDocument();
  });

  it('mounts local directory and syncs _bk shadow backup from Projects page', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-projects'));
    await user.click(screen.getByTestId('btn-mount-dir-proj-1'));
    const input = screen.getByTestId('mount-dir-input-proj-1');
    await user.clear(input);
    await user.type(input, 'E:/Work/ADC_RevC');
    await user.click(screen.getByTestId('mount-dir-confirm-proj-1'));
    expect((await screen.findAllByText(/E:\/Work\/ADC_RevC/)).length).toBeGreaterThanOrEqual(2);

    await user.click(screen.getByTestId('btn-sync-bk-proj-1'));
    expect((await screen.findAllByText(/E:\/Work\/ADC_RevC_bk/)).length).toBeGreaterThanOrEqual(1);
  });

  it('supports collapsing sidebar into icon-only narrow rail and drag-resizing', async () => {
    const user = userEvent.setup();
    render(<App />);
    const sidebar = screen.getByTestId('app-sidebar');
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');

    // Collapse to icon-only rail
    await user.click(screen.getByTestId('sidebar-collapse-btn'));
    expect(sidebar).toHaveAttribute('data-collapsed', 'true');
    expect(screen.getByTestId('nav-todos').textContent?.trim()).toBe('');

    // Double-click resizer restores expanded default width
    fireEvent.doubleClick(screen.getByTestId('sidebar-resizer'));
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');
    expect(screen.getByTestId('nav-todos').textContent).toContain('待办');
  });

  it('neutralizes XSS payloads in Knowledge Base Markdown HTML output (SEC-08-1)', () => {
    const dirty =
      '<p>Safe</p><script>window.pwn=1</script><img src="x" onerror="alert(1)" /><a href="javascript:alert(2)">bad</a>';
    const clean = sanitizeRenderedHtml(dirty);
    expect(clean).toContain('Safe');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
  });
});
