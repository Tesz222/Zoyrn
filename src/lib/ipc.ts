import type {
  ChangeLogDTO,
  ChangeQueueDTO,
  ContactDTO,
  DeskItemDTO,
  FileNodeDTO,
  FileRelationDTO,
  HostDiagDTO,
  KnowledgeDocDTO,
  LanHostDTO,
  LanMessageDTO,
  LanMessengerStatusDTO,
  LibraryItemDTO,
  LocalNicDTO,
  McpAuditDTO,
  ProjectDTO,
  QuickNoteDTO,
  RelationProposalDTO,
  TodoDTO,
} from '../types/zoyrn';
import { createStandardDirNodes, discoverRelationsInBrowser } from './standardDirs';

export interface ZoyrnInitialData {
  projects: ProjectDTO[];
  files: FileNodeDTO[];
  relations: FileRelationDTO[];
  changeQueue: ChangeQueueDTO[];
  changeLogs: ChangeLogDTO[];
  todos: TodoDTO[];
  deskItems: DeskItemDTO[];
  libraryItems: LibraryItemDTO[];
  knowledgeDocs: KnowledgeDocDTO[];
  quickNotes: QuickNoteDTO[];
  contacts: ContactDTO[];
  lanMessages: LanMessageDTO[];
  mcpConfig: { mode: 'off' | 'read' | 'write'; port: number; token: string };
  mcpAudits: McpAuditDTO[];
}

function ipToU32(a: number, b: number, c: number, d: number): number {
  return (((a << 24) | (b << 16) | (c << 8) | d) >>> 0);
}

function parseCidrRange(cidr: string): { net: number; bcast: number; prefix: number; octets: [number, number, number, number] } | null {
  const m = cidr.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
  if (!m) return null;
  const [a, b, c, d, prefix] = m.slice(1).map(Number);
  if ([a, b, c, d].some((v) => v > 255) || prefix > 32) return null;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  const net = (ipToU32(a, b, c, d) & mask) >>> 0;
  const bcast = (net | (~mask >>> 0)) >>> 0;
  return { net, bcast, prefix, octets: [a, b, c, d] };
}

export function isPrivateCidr(
  cidr: string,
  allowCustomIntranet = false,
  localNicCidrs: string[] = []
): { ok: boolean; error?: string } {
  const parsed = parseCidrRange(cidr);
  if (!parsed) return { ok: false, error: 'CIDR 格式无效（示例：192.168.1.0/24 或 129.168.10.0/24）' };
  const { net, bcast, prefix, octets } = parsed;
  const [a, b] = octets;
  if (prefix < 22 || prefix > 30) {
    return { ok: false, error: `前缀 /${prefix} 超出范围：仅允许 /22 ~ /30（最多 1022 台内网主机）` };
  }
  if (a === 0 || a === 127 || a >= 224) {
    return { ok: false, error: '禁止扫描环回 (127.x)、组播 (224+) 或保留广播地址' };
  }
  const builtinIntranet =
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254);

  const matchesLocalNic = localNicCidrs.some((nc) => {
    const nr = parseCidrRange(nc);
    return nr ? net <= nr.bcast && bcast >= nr.net : false;
  });

  if (!allowCustomIntranet && !builtinIntranet && !matchesLocalNic) {
    return {
      ok: false,
      error:
        '仅默认扫描标准私有内网段（10/8、172.16/12、192.168/16、100.64/10）。若贵司使用 129.168.x.x 等企业内网段，请勾选「允许企业自定义内网段」或点选本机网卡网段',
    };
  }
  return { ok: true };
}

export function createSeedData(): ZoyrnInitialData {
  return {
    projects: [
      {
        id: 'proj-1',
        code: 'PRJ-2026-01',
        name: 'ADC_SignalChain_RevB',
        description: '高精度采集卡硬件 + FPGA 逻辑 + 信号完整性论文实验',
        archetype: 'hardware_fpga',
        domainPacks: ['hardware_fpga', 'research_academic'],
        rootDir: 'E:/Work/ADC_SignalChain_RevB',
        bkEnabled: true,
        bkDir: 'E:/Work/ADC_SignalChain_RevB_bk',
        bkLargeFileMb: 20,
        lastBkCommit: 'a7f3c91',
        rootCount: 2,
        pendingChanges: 1,
        updatedAt: '2026-12-30T10:20:00Z',
      },
      {
        id: 'proj-2',
        code: 'PRJ-2026-02',
        name: 'DSP_Denoise_Lab',
        description: '低信噪比自适应滤波算法仿真与对比实验',
        archetype: 'software_ai',
        domainPacks: ['software_ai', 'research_academic'],
        rootDir: 'E:/Work/DSP_Denoise_Lab',
        bkEnabled: true,
        bkDir: 'E:/Work/DSP_Denoise_Lab_bk',
        bkLargeFileMb: 20,
        rootCount: 1,
        pendingChanges: 0,
        updatedAt: '2026-12-29T18:05:00Z',
      },
    ],
    files: [
      ...createStandardDirNodes('proj-1', 'r-1', '2026-12-28T09:00:00Z'),
      {
        id: 'f-1',
        projectId: 'proj-1',
        rootId: 'r-1',
        relPath: '01_Spec/adc_requirements_v2.md',
        displayAlias: 'ADC 系统指标需求书',
        isDir: false,
        lifecycle: 'frozen',
        role: 'input_spec',
        size: 18400,
        frozenTampered: false,
        hidden: false,
        versionLabel: 'v2 · 定稿',
        note: '系统底噪要求 <= -110 dBFS',
        updatedAt: '2026-12-28T09:00:00Z',
      },
      {
        id: 'f-2',
        projectId: 'proj-1',
        rootId: 'r-1',
        relPath: '04_Sim_Exp/ldo_ripple_sim.cir',
        displayAlias: 'LDO 电源纹波 SPICE 仿真',
        isDir: false,
        lifecycle: 'living',
        role: 'sim_exp',
        size: 4620,
        frozenTampered: false,
        hidden: false,
        note: '重点观察 100kHz~10MHz PSRR',
        updatedAt: '2026-12-30T10:15:00Z',
      },
      {
        id: 'f-3',
        projectId: 'proj-1',
        rootId: 'r-1',
        relPath: '05_Test_Verify/power_test_20261230.md',
        displayAlias: '电源实测报告 (RevB)',
        isDir: false,
        lifecycle: 'living',
        role: 'test_report',
        size: 12900,
        frozenTampered: false,
        hidden: false,
        note: '含示波器 20MHz 带宽限制实测数据，参见 [[adc_requirements_v2|ADC底噪指标]]',
        updatedAt: '2026-12-30T10:20:00Z',
      },
      {
        id: 'f-4',
        projectId: 'proj-1',
        rootId: 'r-1',
        relPath: '05_Test_Verify/scope_ldo_12mV.png',
        isDir: false,
        lifecycle: 'record',
        role: 'test_report',
        size: 482000,
        frozenTampered: false,
        hidden: false,
        updatedAt: '2026-12-30T09:50:00Z',
      },
      {
        id: 'f-5',
        projectId: 'proj-1',
        rootId: 'r-1',
        relPath: '06_Issue_Change/ec_20261230_ldo_cap.md',
        displayAlias: 'ECO 电源电容整改单',
        isDir: false,
        lifecycle: 'living',
        role: 'change_issue',
        size: 3800,
        frozenTampered: false,
        hidden: false,
        note: '针对 [[power_test_20261230|电源实测报告]] 的 18.4mV 纹波超标执行整改，并复核 ldo_ripple_sim.cir',
        updatedAt: '2026-12-30T10:25:00Z',
      },
      {
        id: 'f-legacy-1',
        projectId: 'proj-1',
        rootId: 'r-1',
        relPath: 'tek0014_unfiled_scope.png',
        displayAlias: '待归档示波器旧截图',
        isDir: false,
        lifecycle: 'living',
        role: 'reference',
        size: 295000,
        frozenTampered: false,
        hidden: false,
        note: '根目录遗留散乱文件，可在导图中拖拽归位至 05_Test_Verify',
        updatedAt: '2026-12-27T15:10:00Z',
      },
      ...createStandardDirNodes('proj-2', 'r-2', '2026-12-29T18:00:00Z'),
      {
        id: 'f-p2-1',
        projectId: 'proj-2',
        rootId: 'r-2',
        relPath: '03_Design/lms_denoise.py',
        displayAlias: 'LMS 自适应降噪脚本',
        isDir: false,
        lifecycle: 'living',
        role: 'design_code',
        size: 6120,
        frozenTampered: false,
        hidden: false,
        updatedAt: '2026-12-29T18:05:00Z',
      },
    ],
    relations: [
      {
        id: 'rel-1',
        projectId: 'proj-1',
        sourceRefId: 'f-1',
        targetRefId: 'f-2',
        relationType: 'references',
        label: '依据噪声指标建立仿真',
      },
      {
        id: 'rel-2',
        projectId: 'proj-1',
        sourceRefId: 'f-2',
        targetRefId: 'f-3',
        relationType: 'verifies',
        label: '实测验证仿真纹波',
      },
      {
        id: 'rel-3',
        projectId: 'proj-1',
        sourceRefId: 'f-4',
        targetRefId: 'f-3',
        relationType: 'produces',
        label: '示波器证据附图',
      },
    ],
    changeQueue: [
      {
        id: 'cq-1',
        projectId: 'proj-1',
        fileRefId: 'f-3',
        relPath: '05_Test_Verify/power_test_20261230.md',
        diffPreview: '- 3.3V 纹波峰峰值: 18.4 mV\n+ 3.3V 纹波峰峰值: 11.2 mV (增加 22uF MLCC 后达标)\n+ 结论: 满足 ADC 模拟供电指标',
        sizeBytes: 12900,
        isLargeBinary: false,
        status: 'pending',
        detectedAt: '2026-12-30T10:20:00Z',
      },
    ],
    changeLogs: [
      {
        id: 'cl-1',
        projectId: 'proj-1',
        fileRefId: 'f-2',
        relPath: '04_Sim_Exp/ldo_ripple_sim.cir',
        summary: '补充输出端 10uF+0.1uF 寄生 ESR 参数，收敛纹波仿真误差',
        bkCommitHash: 'a7f3c91',
        source: 'manual',
        createdAt: '2026-12-29T16:40:00Z',
      },
    ],
    todos: [
      {
        id: 't-1',
        projectId: 'proj-1',
        fileRefId: 'f-3',
        fileRelPath: '05_Test_Verify/power_test_20261230.md',
        title: '复测满载工况下 LDO 纹波与温升',
        note: '负载拉至 1.2A 持续 15 分钟记录热成像',
        done: false,
        priority: 1,
        important: true,
        tags: ['调板', '电源'],
        dueDate: '2026-12-31',
      },
      {
        id: 't-2',
        projectId: 'proj-1',
        parentId: 't-1',
        title: '对比空载与满载 100kHz 频谱峰值',
        note: '',
        done: true,
        priority: 2,
        important: false,
        tags: ['测试'],
      },
    ],
    deskItems: [
      {
        id: 'desk-1',
        absPath: 'E:/Download/tek0014_ldo_ripple.png',
        name: 'tek0014_ldo_ripple.png',
        size: 364200,
        source: 'drop',
        status: 'new',
        receivedAt: '2026-12-30T10:12:00Z',
      },
    ],
    libraryItems: [
      {
        id: 'lib-1',
        category: 'component_datasheet',
        code: 'TPS7A4700',
        title: '36V 1A 超低噪声 (4uVRMS) LDO 稳压器手册',
        vendorOrSource: 'Texas Instruments',
        status: 'recommended',
        tags: ['LDO', '低噪声', '模拟供电'],
        note: 'RevB 模拟前端主选型',
      },
      {
        id: 'lib-2',
        category: 'standard_spec',
        code: 'IPC-2221B',
        title: '印制板设计通用标准',
        vendorOrSource: 'IPC',
        status: 'active',
        tags: ['PCB', '爬电距离'],
        note: '高压与模拟隔离间距依据',
      },
      {
        id: 'lib-3',
        category: 'research_paper',
        code: 'IEEE-TIM-2025',
        title: 'Sub-Microvolt Noise Floor Calibration in Mixed-Signal DAQ Systems',
        vendorOrSource: 'IEEE Trans. Instrum. Meas.',
        status: 'active',
        tags: ['ADC', '噪声标定'],
        note: '第 4 节参考电源退耦拓扑',
      },
    ],
    knowledgeDocs: [
      {
        id: 'doc-1',
        projectId: 'proj-1',
        title: 'RevB 上电时序与纹波调测笔记',
        content:
          '# RevB 电源调测记录\n\n目标噪声电压：$V_{n,\\mathrm{rms}} = \\sqrt{\\int_{f_1}^{f_2} S_v(f)\\,df}$\n\n```verilog\n// FPGA Power-Good 同步检测\nalways @(posedge clk) begin\n  pg_sync <= {pg_sync[0], pgood_in};\nend\n```\n\n```mermaid\ngraph LR\n  Input12V --> Buck5V --> LDO3V3 --> ADC\n```',
        snapshots: [
          {
            id: 'snap-1',
            name: '初版记录 v1',
            content: '# RevB 电源调测记录\n\n初测 18.4 mV。',
            createdAt: '2026-12-29T14:00:00Z',
          },
        ],
        updatedAt: '2026-12-30T10:18:00Z',
      },
    ],
    quickNotes: [
      {
        id: 'qn-1',
        content: 'R14 临时手焊改为 4.7k 观察软启动时间\n若无过冲则合入 RevC 原理图',
        color: 'yellow',
        pinned: true,
        projectId: 'proj-1',
        updatedAt: '2026-12-30T09:30:00Z',
      },
    ],
    contacts: [
      {
        id: 'c-1',
        orgName: '实验室硬件组',
        orgKind: 'internal',
        name: '林工',
        role: 'FPGA / 时序验证',
        phone: '138-0000-2048',
        email: 'lin@lab.local',
        lanIp: '192.168.1.24',
        lanMac: '00:1E:10:8A:2F:11',
        lanHostname: 'lab-fpga-ws01',
        lanVendor: 'Huawei',
      },
      {
        id: 'c-2',
        orgName: 'Texas Instruments',
        orgKind: 'vendor_fae',
        name: '陈工',
        role: '电源线 FAE',
        phone: '139-0000-3306',
        email: 'chen.fae@ti.example',
      },
    ],
    lanMessages: [
      {
        id: 'lm-1',
        direction: 'incoming',
        peerIp: '192.168.1.24',
        peerName: '林工',
        kind: 'text',
        body: 'RevB 采集板时钟抖动数据测完了，我把 CSV 原始波形直传给你，直接归位到 05_Test_Verify 就行。',
        sha256Verified: false,
        protocol: 'zoyrn_tcp',
        sentAt: '2026-12-30T10:15:00Z',
      },
      {
        id: 'lm-2',
        direction: 'incoming',
        peerIp: '192.168.1.24',
        peerName: '林工',
        kind: 'file',
        body: 'RevB 100MHz 采样时钟抖动实测数据',
        fileName: 'revb_clock_jitter.csv',
        fileSize: 48200,
        filePath: 'E:/Zoyrn_Workspace/LanInbox/revb_clock_jitter.csv',
        sha256: 'c4e9b2f018a73e55d902b11a64f09d2c',
        sha256Verified: true,
        protocol: 'zoyrn_tcp',
        sentAt: '2026-12-30T10:16:00Z',
      },
    ],
    mcpConfig: {
      mode: 'read',
      port: 37300,
      token: '7f4a9c2e1b8d30f6a5e192c4d8b031ef',
    },
    mcpAudits: [
      {
        id: 'aud-1',
        actor: 'mcp',
        toolName: 'zoyrn_add_todo',
        targetTable: 'todos',
        targetId: 't-2',
        summary: '新增子待办：对比空载与满载 100kHz 频谱峰值',
        status: 'applied',
        createdAt: '2026-12-30T09:15:00Z',
      },
    ],
  };
}

export function createSeedFileContents(): Record<string, string> {
  return {
    'f-1': '# ADC 系统指标需求书 v2（定稿）\n\n- 模拟前端 3.3V 电源纹波峰峰值 <= 15 mV\n- 系统底噪 <= -110 dBFS\n',
    'f-2': '* LDO 电源纹波 SPICE 仿真\n* 对应需求：adc_requirements_v2.md\n.tran 1u 10m\n.end\n',
    'f-3':
      '# 电源实测报告 (RevB)\n\n本轮测试对照 [[adc_requirements_v2|ADC底噪与纹波指标]] 执行，并复测 20MHz 带宽限制下的满载纹波（实测 11.2 mVpp）。\n',
    'f-5':
      '# ECO 电源电容整改单 (2026-12-30)\n\n针对 [[power_test_20261230|电源实测报告]] 中初测 18.4mV 偏高的问题，并联 22uF MLCC 后达标，已同步核对 ldo_ripple_sim.cir 仿真模型。\n',
  };
}

export async function invokeDiscoverDocumentRelations(
  projectId: string,
  rootDir: string,
  includeAi: boolean,
  fallbackFiles: FileNodeDTO[],
  fallbackContents: Record<string, string>,
  existingRelations: FileRelationDTO[]
): Promise<RelationProposalDTO[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<
      Array<{
        id: string;
        source_ref_id: string;
        source_rel_path: string;
        target_ref_id: string;
        target_rel_path: string;
        relation_type: RelationProposalDTO['relationType'];
        label: string;
        evidence: string;
        origin: RelationProposalDTO['origin'];
      }>
    >('discover_document_relations', { projectId, rootDir, includeAi });
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      id: r.id,
      sourceRefId: r.source_ref_id,
      sourceRelPath: r.source_rel_path,
      targetRefId: r.target_ref_id,
      targetRelPath: r.target_rel_path,
      relationType: r.relation_type,
      label: r.label,
      evidence: r.evidence,
      origin: r.origin,
    }));
  }
  return discoverRelationsInBrowser(fallbackFiles, fallbackContents, existingRelations, includeAi);
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function normalizePosixRelPath(raw: string): { ok: true; path: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: '路径不能为空' };
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/.test(trimmed)) {
    return { ok: false, error: '安全拦截：不允许使用绝对路径或盘符路径' };
  }
  const parts: string[] = [];
  for (const seg of trimmed.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return { ok: false, error: '安全拦截：禁止路径穿越 (..)' };
    if (/[<>:"|?*\0]/.test(seg)) return { ok: false, error: `文件名包含非法字符：${seg}` };
    parts.push(seg);
  }
  if (parts.length === 0) return { ok: false, error: '路径无效' };
  return { ok: true, path: parts.join('/') };
}

export async function invokeFsCreateDir(
  projectId: string,
  rootId: string,
  rootDir: string,
  relPath: string
): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('fs_create_dir', { projectId, rootId, rootDir, relPath });
  }
}

export async function invokeFsCreateFile(
  projectId: string,
  rootId: string,
  rootDir: string,
  relPath: string,
  content: string
): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('fs_create_file', { projectId, rootId, rootDir, relPath, content });
  }
}

export async function invokeFsRenameOrMove(
  projectId: string,
  rootDir: string,
  fileRefId: string,
  newRelPath: string,
  forceFrozen: boolean
): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('fs_rename_or_move', { projectId, rootDir, fileRefId, newRelPath, forceFrozen });
  }
}

export interface FilePreviewResult {
  relPath: string;
  kind: 'text' | 'image' | 'binary';
  sizeBytes: number;
  truncated: boolean;
  content: string;
}

export interface ShadowBkSyncResult {
  bkDir: string;
  syncedGitFiles: number;
  manifestLargeFiles: number;
  lastCommitHash: string;
}

export interface MountScanFrontendResult {
  rootDir: string;
  scannedFiles: number;
  ignoredEntries: number;
  elapsedMs: number;
  files?: FileNodeDTO[];
}

export async function invokeMountAndScanDir(
  projectCode: string,
  projectName: string,
  archetype: string,
  rootDir: string
): Promise<MountScanFrontendResult> {
  const cleanDir = rootDir.trim();
  if (!cleanDir) {
    throw new Error('请输入有效的本地目录路径');
  }
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<{
      project_id: string;
      root_id: string;
      root_dir: string;
      report: { scanned_files: number; ignored_entries: number; elapsed_ms: number };
      files: Array<{
        id: string;
        project_id: string;
        root_id: string;
        rel_path: string;
        is_dir: boolean;
        display_alias?: string | null;
        lifecycle: FileNodeDTO['lifecycle'];
        role: FileNodeDTO['role'];
        size: number;
        frozen_tampered: boolean;
        hidden: boolean;
      }>;
    }>('mount_and_scan_project_dir', {
      projectCode,
      projectName,
      archetype,
      rootDir: cleanDir,
    });
    const now = new Date().toISOString();
    return {
      rootDir: raw.root_dir,
      scannedFiles: raw.report.scanned_files,
      ignoredEntries: raw.report.ignored_entries,
      elapsedMs: raw.report.elapsed_ms,
      files: raw.files.map((f) => ({
        id: f.id,
        projectId: f.project_id,
        rootId: f.root_id,
        relPath: f.rel_path,
        displayAlias: f.display_alias ?? undefined,
        isDir: f.is_dir,
        lifecycle: f.lifecycle,
        role: f.role,
        size: f.size,
        frozenTampered: f.frozen_tampered,
        hidden: f.hidden,
        updatedAt: now,
      })),
    };
  }

  return {
    rootDir: cleanDir.replace(/\\/g, '/'),
    scannedFiles: 4,
    ignoredEntries: 2,
    elapsedMs: 12,
  };
}

export async function invokeSyncShadowBk(
  projectCode: string,
  projectName: string,
  rootDir: string,
  commitMessage: string
): Promise<ShadowBkSyncResult> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<{
      bk_dir: string;
      synced_git_files: number;
      manifest_large_files: number;
      last_commit_hash?: string | null;
    }>('sync_project_shadow_bk', {
      projectCode,
      projectName,
      rootDir,
      commitMessage,
    });
    return {
      bkDir: res.bk_dir,
      syncedGitFiles: res.synced_git_files,
      manifestLargeFiles: res.manifest_large_files,
      lastCommitHash: res.last_commit_hash || 'head',
    };
  }

  const hash = Math.random().toString(16).slice(2, 9);
  const norm = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
  return {
    bkDir: `${norm}_bk`,
    syncedGitFiles: 4,
    manifestLargeFiles: 0,
    lastCommitHash: hash,
  };
}

export async function invokeReadFilePreview(
  rootDir: string,
  relPath: string,
  fallbackContent?: string
): Promise<FilePreviewResult> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<{
      rel_path: string;
      kind: 'text' | 'image' | 'binary';
      size_bytes: number;
      truncated: boolean;
      content: string;
    }>('fs_read_preview', { rootDir, relPath });
    return {
      relPath: res.rel_path,
      kind: res.kind,
      sizeBytes: res.size_bytes,
      truncated: res.truncated,
      content: res.content,
    };
  }

  const body =
    fallbackContent ??
    `# 文件预览：${relPath}\n\n挂载根目录：${rootDir}\n状态：浏览器沙箱预览（在 Tauri 桌面端将直接读取本地磁盘真实文件内容）`;
  return {
    relPath,
    kind: /\.(png|jpe?g|webp|gif|bmp)$/i.test(relPath) ? 'image' : 'text',
    sizeBytes: new Blob([body]).size,
    truncated: false,
    content: body,
  };
}

export async function invokeFsDeleteToTrash(
  projectId: string,
  rootDir: string,
  fileRefId: string,
  forceFrozen: boolean
): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('fs_delete_to_trash', { projectId, rootDir, fileRefId, forceFrozen });
  }
}

export interface ScannedLibraryDTO {
  relPath: string;
  code: string;
  title: string;
  category: LibraryItemDTO['category'];
  tags: string[];
}

export interface ScannedKnowledgeDTO {
  relPath: string;
  title: string;
  content: string;
}

export function inferLibraryMetaFromFilename(filename: string): {
  code: string;
  title: string;
  category: LibraryItemDTO['category'];
  tags: string[];
} {
  const clean = filename.replace(/\\/g, '/');
  const base = clean.split('/').pop() || clean;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  const lower = clean.toLowerCase();

  let category: LibraryItemDTO['category'] = 'component_datasheet';
  if (/paper|ieee|arxiv|论文/.test(lower)) category = 'research_paper';
  else if (/ipc|iec|iso|gb[-_]?|标准/.test(lower)) category = 'standard_spec';
  else if (/guide|spec_norm|规范/.test(lower)) category = 'internal_guideline';
  else if (/api|sdk|manual/.test(lower) || ext === 'md') category = 'tool_api_doc';

  const tokenWithDigit = stem
    .split(/[_\-\s]+/)
    .find((t) => t.length >= 3 && /\d/.test(t));
  const code = tokenWithDigit ? tokenWithDigit.toUpperCase() : 'REF-AUTO';

  const tags: string[] = [];
  if (ext) tags.push(ext.toUpperCase());
  const slash = clean.indexOf('/');
  if (slash > 0) tags.push(clean.slice(0, slash));

  return {
    code,
    title: stem.replace(/_/g, ' '),
    category,
    tags,
  };
}

export async function invokeMigrateWorkspaceDir(
  oldDir: string,
  newDir: string
): Promise<{ movedFiles: number; skippedExisting: number }> {
  const cleanNew = newDir.trim();
  if (!cleanNew) throw new Error('新目录路径不能为空');
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<{ moved_files: number; skipped_existing: number }>(
      'migrate_workspace_dir',
      { oldDir, newDir: cleanNew }
    );
    return { movedFiles: res.moved_files, skippedExisting: res.skipped_existing };
  }
  return { movedFiles: 3, skippedExisting: 0 };
}

export async function invokeScanLibraryDir(dir: string): Promise<ScannedLibraryDTO[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<
      Array<{ rel_path: string; code: string; title: string; category: LibraryItemDTO['category']; tags: string[] }>
    >('scan_library_dir', { dir });
    return rows.map((r) => ({
      relPath: r.rel_path,
      code: r.code,
      title: r.title,
      category: r.category,
      tags: r.tags,
    }));
  }
  return [
    {
      relPath: 'power/AD7177-2_32bit_SigmaDelta_ADC.pdf',
      code: 'AD7177-2',
      title: 'AD7177-2 32-Bit Low Noise Sigma-Delta ADC Datasheet',
      category: 'component_datasheet',
      tags: ['PDF', 'power', 'ADC'],
    },
    {
      relPath: 'standards/JESD204C_HighSpeed_Interface.pdf',
      code: 'JESD204C',
      title: 'JESD204C Serial Interface for Data Converters',
      category: 'standard_spec',
      tags: ['PDF', 'standards'],
    },
  ];
}

export async function invokeScanKnowledgeDir(dir: string): Promise<ScannedKnowledgeDTO[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<Array<{ rel_path: string; title: string; content: string }>>(
      'scan_knowledge_dir',
      { dir }
    );
    return rows.map((r) => ({ relPath: r.rel_path, title: r.title, content: r.content }));
  }
  return [
    {
      relPath: 'hardware/pcb_emi_checklist.md',
      title: 'PCB 模拟地分割与 EMI 排查清单',
      content:
        '# PCB 模拟地分割与 EMI 排查清单\n\n关键截止频率：$f_c = \\frac{1}{2\\pi R C}$\n\n- 模拟前端与数字地单点汇接于 ADC 下方\n- 退耦电容 0.1uF 紧贴电源引脚（< 2mm）\n',
    },
  ];
}

export interface RawRustLanHost {
  ip: string;
  hostname?: string | null;
  mac?: string | null;
  vendor?: string | null;
  open_ports?: number[];
  openPorts?: number[];
  rtt_ms?: number | null;
  rttMs?: number | null;
}

export function normalizeLanHost(raw: RawRustLanHost): LanHostDTO {
  const ports = Array.isArray(raw.openPorts)
    ? raw.openPorts
    : Array.isArray(raw.open_ports)
    ? raw.open_ports
    : [];
  return {
    ip: raw.ip,
    hostname: raw.hostname ?? undefined,
    mac: raw.mac ?? undefined,
    vendor: raw.vendor ?? undefined,
    openPorts: ports,
    rttMs: raw.rttMs ?? raw.rtt_ms ?? undefined,
  };
}

export async function invokeDetectLocalNics(): Promise<LocalNicDTO[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<LocalNicDTO[]>('lan_detect_nics');
    return Array.isArray(rows) ? rows : [];
  }
  return [
    {
      name: '以太网 (公司内网)',
      ip: '129.168.10.45',
      mask: '255.255.255.0',
      cidr: '129.168.10.0/24',
      mac: '00:1E:10:8A:2F:01',
      gateway: '129.168.10.1',
    },
    {
      name: '实验室测试台网口',
      ip: '192.168.1.15',
      mask: '255.255.255.0',
      cidr: '192.168.1.0/24',
      mac: '3C:97:0E:22:44:88',
      gateway: '192.168.1.1',
    },
  ];
}

/** Simulated / Tauri-bridged IPOP LAN scanner (supports corporate non-RFC1918 subnets like 129.168.x.x) */
export async function invokeLanScan(
  cidr: string,
  ports: number[],
  allowCustomIntranet = false,
  localNicCidrs: string[] = []
): Promise<LanHostDTO[]> {
  const check = isPrivateCidr(cidr, allowCustomIntranet, localNicCidrs);
  if (!check.ok) {
    throw new Error(check.error);
  }
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<RawRustLanHost[]>('lan_scan_start', {
      cidr,
      ports,
      allowCustomIntranet,
    });
    return (Array.isArray(rows) ? rows : []).map(normalizeLanHost);
  }
  // Deterministic mock scan for browser/Vitest/Playwright verification
  const prefix = cidr.split('.').slice(0, 3).join('.');
  return [
    {
      ip: `${prefix}.1`,
      hostname: 'lab-gateway',
      mac: '00:1E:10:01:02:03',
      vendor: 'Huawei',
      openPorts: [80, 443].filter((p) => ports.includes(p)),
      rttMs: 2,
    },
    {
      ip: `${prefix}.24`,
      hostname: 'lab-fpga-ws01',
      mac: '00:1E:10:8A:2F:11',
      vendor: 'Huawei',
      openPorts: [22, 445, 37310].filter((p) => ports.includes(p) || p === 37310),
      rttMs: 4,
    },
    {
      ip: `${prefix}.88`,
      hostname: 'scope-rigol-bench2',
      mac: 'D8:3A:DD:44:55:66',
      vendor: 'Raspberry Pi',
      openPorts: [22, 80, 8080].filter((p) => ports.includes(p)),
      rttMs: 6,
    },
  ];
}

export async function invokeDiagnoseLanHost(ip: string, ports: number[]): Promise<HostDiagDTO> {
  const cleanIp = ip.trim();
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(cleanIp)) {
    throw new Error('请输入有效的 IPv4 地址（例如 129.168.10.24 或 192.168.1.88）');
  }
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<{
      ip: string;
      reachable: boolean;
      ping_ms?: number | null;
      open_ports?: number[];
      mac?: string | null;
      vendor?: string | null;
      raw_summary: string;
    }>('lan_diagnose_host', { ip: cleanIp, ports });
    return {
      ip: raw.ip,
      reachable: raw.reachable,
      pingMs: raw.ping_ms ?? undefined,
      openPorts: Array.isArray(raw.open_ports) ? raw.open_ports : [],
      mac: raw.mac ?? undefined,
      vendor: raw.vendor ?? undefined,
      rawSummary: raw.raw_summary,
    };
  }
  const open = ports.filter((p) => [22, 80, 443, 37310].includes(p));
  return {
    ip: cleanIp,
    reachable: true,
    pingMs: 3,
    openPorts: open.length > 0 ? open : [37310],
    mac: '00:1E:10:8A:2F:11',
    vendor: 'Huawei',
    rawSummary: `可达 · ICMP 3ms · 开放端口 ${(open.length > 0 ? open : [37310]).join(',')} · MAC 00:1E:10:8A:2F:11`,
  };
}

interface RawLanMessage {
  id: string;
  direction: 'incoming' | 'outgoing';
  peer_ip: string;
  peer_name: string;
  kind: 'text' | 'file';
  body: string;
  file_name?: string | null;
  file_size?: number | null;
  file_path?: string | null;
  sha256?: string | null;
  sha256_verified?: boolean;
  protocol: 'zoyrn_tcp' | 'ipmsg_udp';
  sent_at: string;
}

function normalizeLanMessage(raw: RawLanMessage): LanMessageDTO {
  return {
    id: raw.id,
    direction: raw.direction,
    peerIp: raw.peer_ip,
    peerName: raw.peer_name,
    kind: raw.kind,
    body: raw.body,
    fileName: raw.file_name ?? undefined,
    fileSize: raw.file_size ?? undefined,
    filePath: raw.file_path ?? undefined,
    sha256: raw.sha256 ?? undefined,
    sha256Verified: Boolean(raw.sha256_verified),
    protocol: raw.protocol,
    sentAt: raw.sent_at,
  };
}

export async function invokeLanMessengerStatus(): Promise<LanMessengerStatusDTO> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<{
      listening: boolean;
      port: number;
      local_name: string;
      inbox_dir: string;
      message_count: number;
    }>('lan_messenger_status');
    return {
      listening: raw.listening,
      port: raw.port,
      localName: raw.local_name,
      inboxDir: raw.inbox_dir,
      messageCount: raw.message_count,
    };
  }
  return {
    listening: true,
    port: 37310,
    localName: 'Zoyrn-Workstation',
    inboxDir: 'E:/Zoyrn_Workspace/LanInbox',
    messageCount: 2,
  };
}

export async function invokeLanPollMessages(): Promise<LanMessageDTO[]> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rows = await invoke<RawLanMessage[]>('lan_poll_messages');
    return (Array.isArray(rows) ? rows : []).map(normalizeLanMessage);
  }
  return [];
}

export async function invokeLanSendText(
  targetIp: string,
  targetPort: number,
  senderName: string,
  body: string,
  useIpmsgUdp: boolean
): Promise<LanMessageDTO> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<RawLanMessage>('lan_send_text', {
      targetIp,
      targetPort,
      senderName,
      body,
      useIpmsgUdp,
    });
    return normalizeLanMessage(raw);
  }
  return {
    id: `lm-out-${Date.now()}`,
    direction: 'outgoing',
    peerIp: targetIp,
    peerName: targetIp,
    kind: 'text',
    body,
    sha256Verified: false,
    protocol: useIpmsgUdp ? 'ipmsg_udp' : 'zoyrn_tcp',
    sentAt: new Date().toISOString(),
  };
}

export async function invokeLanSendFile(
  targetIp: string,
  targetPort: number,
  senderName: string,
  localFilePath: string,
  fileName: string,
  fileSize: number,
  note: string
): Promise<LanMessageDTO> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<RawLanMessage>('lan_send_file', {
      targetIp,
      targetPort,
      senderName,
      localFilePath,
      note,
    });
    return normalizeLanMessage(raw);
  }
  return {
    id: `lm-file-${Date.now()}`,
    direction: 'outgoing',
    peerIp: targetIp,
    peerName: targetIp,
    kind: 'file',
    body: note || '局域网直传文件',
    fileName,
    fileSize,
    filePath: localFilePath,
    sha256: 'sandbox-sha256-verified',
    sha256Verified: true,
    protocol: 'zoyrn_tcp',
    sentAt: new Date().toISOString(),
  };
}

export async function invokePlaceReceivedLanFile(
  projectId: string,
  rootId: string,
  rootDir: string,
  receivedAbsPath: string,
  targetStdDir: string
): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('lan_place_received_file', {
      projectId,
      rootId,
      rootDir,
      receivedAbsPath,
      targetStdDir,
    });
  }
}
