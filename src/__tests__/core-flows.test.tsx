import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { computeMindmapLayout } from '../features/mindmap/layout';
import { isPrivateCidr, normalizeLanHost } from '../lib/ipc';
import { sanitizeRenderedHtml } from '../lib/sanitize';

describe('Zoyrn Frontend Core Contracts (T-14..T-18)', () => {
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

  it('enforces fixed 7-tier standard skeleton, legacy tidy-up, frozen lock, and opt-in wikilink/AI relation discovery', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-mindmap'));
    expect(screen.getByTestId('mindmap-root-node')).toBeInTheDocument();
    expect(screen.getByTestId('mindmap-legacy-bucket')).toBeInTheDocument();

    // Selecting locked standard root dir (01_Spec) shows skeleton protection notice
    fireEvent.click(screen.getByTestId('mindmap-dir-d-std-proj-1-1'));
    expect(screen.getByTestId('standard-root-lock-notice')).toBeInTheDocument();

    // Create subfolder inside 03_Design (cannot create arbitrary root dir)
    await user.click(screen.getByTestId('btn-new-folder'));
    await user.selectOptions(screen.getByTestId('fs-create-parent-select'), '03_Design');
    await user.type(screen.getByTestId('fs-create-name-input'), 'fpga_rtl');
    await user.click(screen.getByTestId('fs-create-submit-btn'));
    expect(screen.getAllByText('03_Design/fpga_rtl').length).toBeGreaterThanOrEqual(1);

    // Create new file inside 03_Design/fpga_rtl
    await user.click(screen.getByTestId('btn-new-file'));
    await user.type(screen.getByTestId('fs-create-name-input'), 'adc_ctrl.v');
    await user.click(screen.getByTestId('fs-create-submit-btn'));
    expect(screen.getAllByText('03_Design/fpga_rtl/adc_ctrl.v').length).toBeGreaterThanOrEqual(1);

    // Tidy up legacy unfiled file into 05_Test_Verify -> removes 00 · 待整理旧文件 bucket
    fireEvent.click(screen.getByTestId('mindmap-node-f-legacy-1'));
    await user.selectOptions(screen.getByTestId('fs-move-target-select'), '05_Test_Verify');
    await user.click(screen.getByTestId('fs-move-submit-btn'));
    expect(screen.queryByTestId('mindmap-legacy-bucket')).not.toBeInTheDocument();

    // Frozen baseline file f-1 cannot be deleted directly
    fireEvent.click(screen.getByTestId('mindmap-node-f-1'));
    await user.click(screen.getByTestId('fs-delete-btn'));
    await user.click(screen.getByTestId('fs-delete-confirm-btn'));
    expect(await screen.findByTestId('fs-error-banner')).toHaveTextContent('定稿基线');

    // Opt-in Obsidian [[wikilink]] & AI document relation discovery
    await user.click(screen.getByTestId('btn-discover-relations'));
    expect(screen.getByTestId('relation-discovery-panel')).toBeInTheDocument();
    expect(screen.getByTestId('ai-link-optin-checkbox')).not.toBeChecked();
    expect(screen.getByTestId('btn-scan-ai-relations')).toBeDisabled();

    // Pure offline wikilink scan finds explicit [[...]] proposals
    await user.click(screen.getByTestId('btn-scan-wikilinks'));
    expect(await screen.findByTestId('btn-accept-proposals')).toBeInTheDocument();

    // Opt in to AI semantic reading scan & accept proposals into Mindmap + Backlinks
    await user.click(screen.getByTestId('ai-link-optin-checkbox'));
    expect(screen.getByTestId('btn-scan-ai-relations')).toBeEnabled();
    await user.click(screen.getByTestId('btn-scan-ai-relations'));
    await user.click(screen.getByTestId('btn-accept-proposals'));
    fireEvent.click(screen.getByTestId('mindmap-node-f-1'));
    expect(screen.getByTestId('inspector-backlinks')).toHaveTextContent('电源实测报告');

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

  it('distinguishes unchecked vs checked todos, scans library/knowledge dirs, shows cheatsheet & auto-syncs LAN hosts', async () => {
    const user = userEvent.setup();
    render(<App />);

    // 1. Unchecked todo t-1 has no SVG check icon; checked todo t-2 has SVG check icon
    await user.click(screen.getByTestId('nav-todos'));
    expect(screen.getByTestId('todo-checkbox-t-1').querySelector('svg')).toBeNull();
    expect(screen.getByTestId('todo-checkbox-t-2').querySelector('svg')).not.toBeNull();

    // 2. Library: empty submit displays validation error instead of silent no-op; on-demand scan imports items with auto tags
    await user.click(screen.getByTestId('nav-library'));
    await user.click(screen.getByTestId('lib-submit-btn'));
    expect(screen.getByTestId('lib-form-error')).toBeInTheDocument();
    await user.click(screen.getByTestId('lib-scan-dir-btn'));
    expect((await screen.findAllByText(/AD7177-2/)).length).toBeGreaterThanOrEqual(1);

    // 3. Knowledge: toggle cheatsheet & on-demand directory scan
    await user.click(screen.getByTestId('nav-knowledge'));
    await user.click(screen.getByTestId('kb-cheatsheet-btn'));
    expect(screen.getByTestId('kb-cheatsheet-panel')).toBeInTheDocument();
    await user.click(screen.getByTestId('kb-scan-dir-btn'));
    expect((await screen.findAllByText(/PCB 模拟地分割与 EMI 排查清单/)).length).toBeGreaterThanOrEqual(1);

    // 4. Contacts: LAN scan auto-syncs discovered hosts into contacts
    await user.click(screen.getByTestId('nav-contacts'));
    await user.click(screen.getByTestId('contacts-tab-lan'));
    expect(screen.getByTestId('lan-auto-import-toggle')).toBeChecked();
    await user.click(screen.getByTestId('lan-scan-start-btn'));
    expect((await screen.findAllByText('已同步至通讯录')).length).toBeGreaterThanOrEqual(1);
  });

  it('normalizes Rust snake_case LanHost payload without crashing on open_ports', () => {
    const mapped = normalizeLanHost({
      ip: '192.168.1.50',
      hostname: null,
      mac: '00:1E:10:AA:BB:CC',
      vendor: 'Huawei',
      open_ports: [22, 80],
      rtt_ms: 5,
    });
    expect(mapped.openPorts).toEqual([22, 80]);
    expect(mapped.rttMs).toBe(5);
    expect(mapped.hostname).toBeUndefined();

    const empty = normalizeLanHost({ ip: '192.168.1.51' });
    expect(empty.openPorts).toEqual([]);
  });

  it('supports corporate 129.168.x.x intranet subnets, IPOP chat/file transfer with 1-click standard filing, and Ping diagnostics', async () => {
    expect(isPrivateCidr('129.168.10.0/24', false, []).ok).toBe(false);
    expect(isPrivateCidr('129.168.10.0/24', false, ['129.168.10.0/24']).ok).toBe(true);
    expect(isPrivateCidr('129.168.10.0/24', true, []).ok).toBe(true);
    expect(isPrivateCidr('100.64.1.0/24', false, []).ok).toBe(true);
    expect(isPrivateCidr('127.0.0.0/24', true, []).ok).toBe(false);

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByTestId('nav-contacts'));

    // 1. Send LAN text message & file received -> 1-click place into project 05_Test_Verify
    expect(screen.getByTestId('lan-chat-panel')).toBeInTheDocument();
    await user.type(screen.getByTestId('lan-chat-input'), '收到波形，马上核对');
    await user.click(screen.getByTestId('lan-chat-send-btn'));
    expect(await screen.findByText('收到波形，马上核对')).toBeInTheDocument();

    // Place incoming file lm-2 (revb_clock_jitter.csv) directly into project 05_Test_Verify
    await user.click(screen.getByTestId('lan-file-to-proj-lm-2'));
    expect(await screen.findByTestId('lan-file-placed-lm-2')).toHaveTextContent('05_Test_Verify/revb_clock_jitter.csv');

    // 2. Scan corporate 129.168.10.0/24 subnet via detected NIC chip / custom intranet toggle
    await user.click(screen.getByTestId('contacts-tab-lan'));
    await user.click(screen.getByTestId('lan-allow-custom-toggle'));
    const cidrInput = screen.getByTestId('lan-cidr-input');
    await user.clear(cidrInput);
    await user.type(cidrInput, '129.168.10.0/24');
    await user.click(screen.getByTestId('lan-scan-start-btn'));
    expect(await screen.findByTestId('lan-host-129.168.10.24')).toBeInTheDocument();

    // 3. IPOP Network Tools tab: run single-host Ping & port diagnostic
    await user.click(screen.getByTestId('contacts-tab-tools'));
    await user.click(screen.getByTestId('ipop-diag-run-btn'));
    expect(await screen.findByTestId('ipop-diag-result')).toHaveTextContent('在线可达');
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
