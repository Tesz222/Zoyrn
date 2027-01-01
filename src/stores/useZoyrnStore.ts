import { create } from 'zustand';
import {
  createSeedData,
  createSeedFileContents,
  invokeDetectLocalNics,
  invokeDiagnoseLanHost,
  invokeDiscoverDocumentRelations,
  invokeFsCreateDir,
  invokeFsCreateFile,
  invokeFsDeleteToTrash,
  invokeFsRenameOrMove,
  invokeLanMessengerStatus,
  invokeLanPollMessages,
  invokeLanScan,
  invokeLanSendFile,
  invokeLanSendText,
  invokeMigrateWorkspaceDir,
  invokeMountAndScanDir,
  invokePlaceReceivedLanFile,
  invokeScanKnowledgeDir,
  invokeScanLibraryDir,
  invokeSyncShadowBk,
  normalizePosixRelPath,
} from '../lib/ipc';
import {
  createStandardDirNodes,
  inferRoleFromStandardPath,
  isStandardRootDir,
  STANDARD_PROJECT_DIRS,
  validateUnderStandardSkeleton,
} from '../lib/standardDirs';
import type {
  ChangeLogDTO,
  ChangeQueueDTO,
  ContactDTO,
  DeskItemDTO,
  FileLifecycle,
  FileNodeDTO,
  FileRelationDTO,
  FileRole,
  HostDiagDTO,
  KnowledgeDocDTO,
  LanHostDTO,
  LanMessageDTO,
  LanMessengerStatusDTO,
  LibraryItemDTO,
  LocalNicDTO,
  McpAuditDTO,
  NavRouteId,
  PrimaryNavId,
  ProjectDTO,
  QuickNoteDTO,
  RelationProposalDTO,
  RelationType,
  SearchHitDTO,
  TodoDTO,
} from '../types/zoyrn';
import type { MindmapGroupBy, MindmapLayoutMode } from '../features/mindmap/layout';

export const DEFAULT_PRIMARY_NAV_ORDER: PrimaryNavId[] = [
  'todos',
  'projects',
  'mindmap',
  'workbench',
  'knowledge',
  'library',
  'contacts',
  'agent',
];

export const NAV_LABELS: Record<NavRouteId, string> = {
  todos: '待办',
  projects: '项目',
  mindmap: '导图',
  workbench: '工作台',
  knowledge: '知识库',
  library: '资料库',
  contacts: '通讯录',
  agent: '智能体',
  desk: '案头收件箱',
  notes: '随手记',
  settings: '设置',
};

const HIDDEN_NAV_STORAGE_KEY = 'zoyrn_hidden_nav_v1';
const NAV_ORDER_STORAGE_KEY = 'zoyrn_nav_order_v1';
const SIDEBAR_WIDTH_STORAGE_KEY = 'zoyrn_sidebar_width_v1';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'zoyrn_sidebar_collapsed_v1';
const THEME_STORAGE_KEY = 'zoyrn_theme_v1';
const WORKSPACE_STORAGE_KEY = 'zoyrn_workspace_v17';

function loadNavOrder(): PrimaryNavId[] {
  try {
    const raw = localStorage.getItem(NAV_ORDER_STORAGE_KEY);
    if (!raw) return [...DEFAULT_PRIMARY_NAV_ORDER];
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === DEFAULT_PRIMARY_NAV_ORDER.length &&
      DEFAULT_PRIMARY_NAV_ORDER.every((id) => parsed.includes(id))
    ) {
      return parsed as PrimaryNavId[];
    }
    return [...DEFAULT_PRIMARY_NAV_ORDER];
  } catch {
    return [...DEFAULT_PRIMARY_NAV_ORDER];
  }
}

function loadSidebarWidth(): number {
  try {
    const v = Number(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
    if (Number.isFinite(v) && v >= 180 && v <= 360) return v;
    return 236;
  } catch {
    return 236;
  }
}

function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface PersistedWorkspace {
  projects: ProjectDTO[];
  files: FileNodeDTO[];
  relations: FileRelationDTO[];
  fileContents: Record<string, string>;
  todos: TodoDTO[];
  quickNotes: QuickNoteDTO[];
  changeLogs: ChangeLogDTO[];
  libraryItems?: LibraryItemDTO[];
  knowledgeDocs?: KnowledgeDocDTO[];
  contacts?: ContactDTO[];
  libraryDir?: string;
  knowledgeDir?: string;
  autoImportLanHosts?: boolean;
  allowCustomIntranet?: boolean;
  lanMessages?: LanMessageDTO[];
}

function loadPersistedWorkspace(): Partial<PersistedWorkspace> | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.projects) && Array.isArray(parsed.files)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function loadHiddenNav(): PrimaryNavId[] {
  try {
    const raw = localStorage.getItem(HIDDEN_NAV_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadTheme(): 'light' | 'dark' {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export type FocusFilterMode = 'all' | 'living' | 'frozen' | 'recent_7d' | 'chain';

export interface AgentProposal {
  id: string;
  kind: 'change_summary' | 'todo' | 'relation';
  title: string;
  payload: string;
  targetId?: string;
}

interface MindmapSnapshot {
  files: FileNodeDTO[];
  relations: FileRelationDTO[];
}

interface ZoyrnState {
  activeRoute: NavRouteId;
  navOrder: PrimaryNavId[];
  hiddenNavIds: PrimaryNavId[];
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  theme: 'light' | 'dark';

  projects: ProjectDTO[];
  selectedProjectId: string;
  files: FileNodeDTO[];
  fileContents: Record<string, string>;
  relations: FileRelationDTO[];
  selectedFileId: string | null;
  mindmapLayout: MindmapLayoutMode;
  mindmapGroupBy: MindmapGroupBy;
  fsSyncEnabled: boolean;
  collapsedNodeIds: string[];
  focusFilter: FocusFilterMode;
  undoStack: MindmapSnapshot[];
  redoStack: MindmapSnapshot[];
  aiLinkOptIn: boolean;
  relationProposals: RelationProposalDTO[];
  discoveringRelations: boolean;

  changeQueue: ChangeQueueDTO[];
  changeLogs: ChangeLogDTO[];
  todos: TodoDTO[];
  deskItems: DeskItemDTO[];
  libraryItems: LibraryItemDTO[];
  libraryDir: string;
  knowledgeDocs: KnowledgeDocDTO[];
  knowledgeDir: string;
  quickNotes: QuickNoteDTO[];
  contacts: ContactDTO[];
  selectedContactId: string | null;
  localNics: LocalNicDTO[];
  lanHosts: LanHostDTO[];
  lanScanning: boolean;
  lanError: string | null;
  autoImportLanHosts: boolean;
  allowCustomIntranet: boolean;
  lanMessages: LanMessageDTO[];
  lanMessengerStatus: LanMessengerStatusDTO;
  hostDiagResult: HostDiagDTO | null;
  hostDiagLoading: boolean;

  mcpConfig: { mode: 'off' | 'read' | 'write'; port: number; token: string };
  mcpAudits: McpAuditDTO[];

  // Global overlays
  searchOpen: boolean;
  previewFileId: string | null;
  changeQueueOpen: boolean;
  agentDockOpen: boolean;
  shortcutHelpOpen: boolean;
  agentProposals: AgentProposal[];
  toastMessage: string | null;

  // Actions
  setRoute: (route: NavRouteId) => void;
  toggleNavHidden: (id: PrimaryNavId) => void;
  reorderNav: (fromId: PrimaryNavId, toId: PrimaryNavId) => void;
  resetNavOrder: () => void;
  setSidebarWidth: (width: number) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setTheme: (theme: 'light' | 'dark') => void;
  selectProject: (id: string) => void;
  createProject: (input: {
    code: string;
    name: string;
    description: string;
    archetype: string;
    domainPacks: string[];
    rootDir?: string;
  }) => void;
  mountProjectDirectory: (
    projectId: string,
    absDirPath: string
  ) => Promise<{ ok: boolean; error?: string }>;
  syncProjectShadowBk: (
    projectId: string,
    message?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  resetDemoData: () => void;
  selectFile: (id: string | null) => void;
  setMindmapLayout: (mode: MindmapLayoutMode) => void;
  setMindmapGroupBy: (groupBy: MindmapGroupBy) => void;
  setFsSyncEnabled: (enabled: boolean) => void;
  toggleCollapseNode: (nodeId: string) => void;
  setFocusFilter: (mode: FocusFilterMode) => void;
  fsCreateDir: (parentRelPath: string, folderName: string) => Promise<{ ok: boolean; error?: string }>;
  fsCreateFile: (
    parentRelPath: string,
    fileName: string,
    content?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  fsRenameOrMove: (
    fileId: string,
    newRelPath: string,
    forceFrozen?: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  fsDeleteToTrash: (
    fileId: string,
    forceFrozen?: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  updateFileMeta: (
    fileId: string,
    patch: { lifecycle?: FileLifecycle; role?: FileRole; displayAlias?: string; hidden?: boolean; note?: string }
  ) => void;
  toggleHideSelectedFile: () => void;
  addRelation: (sourceId: string, targetId: string, type: RelationType, label: string) => void;
  setAiLinkOptIn: (enabled: boolean) => void;
  discoverRelations: (includeAi: boolean) => Promise<RelationProposalDTO[]>;
  acceptRelationProposals: (ids: string[]) => void;
  dismissRelationProposal: (id: string) => void;
  clearRelationProposals: () => void;
  undoMindmap: () => void;
  redoMindmap: () => void;

  commitChangeItem: (queueId: string, summary: string, source?: 'manual' | 'agent') => void;
  addTodo: (title: string, projectId?: string, fileRefId?: string) => void;
  toggleTodoDone: (todoId: string) => void;
  placeDeskItem: (deskId: string, projectId: string, mode: 'ref' | 'move') => void;
  addLibraryItem: (item: Omit<LibraryItemDTO, 'id'>) => void;
  setLibraryDir: (newDir: string, migrateFiles: boolean) => Promise<{ ok: boolean; error?: string }>;
  scanLibraryDirNow: () => Promise<{ ok: boolean; added: number; error?: string }>;
  addKnowledgeDoc: (title: string, content?: string, filePath?: string) => string;
  updateKnowledgeDoc: (docId: string, content: string) => void;
  snapshotKnowledgeDoc: (docId: string, name: string) => void;
  restoreKnowledgeDoc: (docId: string, snapId: string) => void;
  setKnowledgeDir: (newDir: string, migrateFiles: boolean) => Promise<{ ok: boolean; error?: string }>;
  scanKnowledgeDirNow: () => Promise<{ ok: boolean; added: number; error?: string }>;
  addQuickNote: (content: string, color: QuickNoteDTO['color']) => void;
  convertQuickNoteToTodo: (noteId: string) => void;

  addContact: (c: Omit<ContactDTO, 'id'>) => void;
  selectContact: (id: string | null) => void;
  detectLocalNics: () => Promise<LocalNicDTO[]>;
  setAutoImportLanHosts: (enabled: boolean) => void;
  setAllowCustomIntranet: (enabled: boolean) => void;
  runLanScan: (cidr: string, ports: number[]) => Promise<void>;
  bindLanHostToContact: (host: LanHostDTO, contactId?: string) => void;
  diagnoseLanHost: (ip: string, ports: number[]) => Promise<void>;
  refreshLanMessages: () => Promise<void>;
  sendLanTextMessage: (
    peerIp: string,
    peerName: string,
    body: string,
    useIpmsgUdp?: boolean,
    targetPort?: number
  ) => Promise<{ ok: boolean; error?: string }>;
  sendLanFileMessage: (
    peerIp: string,
    peerName: string,
    localFilePath: string,
    fileName: string,
    fileSize: number,
    note?: string,
    targetPort?: number
  ) => Promise<{ ok: boolean; error?: string }>;
  placeLanFileToProject: (
    msgId: string,
    projectId: string,
    targetStdDir: string
  ) => Promise<{ ok: boolean; error?: string }>;
  saveLanFileToDesk: (msgId: string) => void;

  setMcpMode: (mode: 'off' | 'read' | 'write') => void;
  rotateMcpToken: () => void;
  undoMcpAudit: (auditId: string) => void;

  setSearchOpen: (open: boolean) => void;
  setPreviewFileId: (fileId: string | null) => void;
  setChangeQueueOpen: (open: boolean) => void;
  setAgentDockOpen: (open: boolean) => void;
  setShortcutHelpOpen: (open: boolean) => void;
  generateAgentProposal: (action: 'summarize_change' | 'suggest_todo') => void;
  applyAgentProposal: (proposalId: string) => void;
  searchGlobal: (query: string) => SearchHitDTO[];
  showToast: (msg: string) => void;
}

const seed = createSeedData();
const persisted = loadPersistedWorkspace();
const initialTheme = loadTheme();
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = initialTheme;
}

const initialProjects = persisted?.projects?.length ? persisted.projects : seed.projects;
const initialFiles = persisted?.files?.length ? persisted.files : seed.files;

export const useZoyrnStore = create<ZoyrnState>((set, get) => ({
  activeRoute: 'todos',
  navOrder: loadNavOrder(),
  hiddenNavIds: loadHiddenNav(),
  sidebarWidth: loadSidebarWidth(),
  sidebarCollapsed: loadSidebarCollapsed(),
  theme: initialTheme,

  projects: initialProjects,
  selectedProjectId: initialProjects[0]?.id ?? '',
  files: initialFiles,
  fileContents: persisted?.fileContents && Object.keys(persisted.fileContents).length > 0
    ? persisted.fileContents
    : createSeedFileContents(),
  relations: persisted?.relations ?? seed.relations,
  selectedFileId: initialFiles.find((f) => !f.isDir)?.id ?? null,
  mindmapLayout: 'split-lr',
  mindmapGroupBy: 'directory',
  fsSyncEnabled: true,
  collapsedNodeIds: [],
  focusFilter: 'all',
  undoStack: [],
  redoStack: [],
  aiLinkOptIn: false,
  relationProposals: [],
  discoveringRelations: false,

  changeQueue: seed.changeQueue,
  changeLogs: persisted?.changeLogs ?? seed.changeLogs,
  todos: persisted?.todos ?? seed.todos,
  deskItems: seed.deskItems,
  libraryItems: persisted?.libraryItems?.length ? persisted.libraryItems : seed.libraryItems,
  libraryDir: persisted?.libraryDir || 'E:/Zoyrn_Workspace/Library',
  knowledgeDocs: persisted?.knowledgeDocs?.length ? persisted.knowledgeDocs : seed.knowledgeDocs,
  knowledgeDir: persisted?.knowledgeDir || 'E:/Zoyrn_Workspace/Knowledge',
  quickNotes: persisted?.quickNotes ?? seed.quickNotes,
  contacts: persisted?.contacts?.length ? persisted.contacts : seed.contacts,
  selectedContactId: (persisted?.contacts?.length ? persisted.contacts : seed.contacts)[0]?.id ?? null,
  localNics: [],
  lanHosts: [],
  lanScanning: false,
  lanError: null,
  autoImportLanHosts: persisted?.autoImportLanHosts ?? true,
  allowCustomIntranet: persisted?.allowCustomIntranet ?? false,
  lanMessages: persisted?.lanMessages?.length ? persisted.lanMessages : seed.lanMessages,
  lanMessengerStatus: {
    listening: true,
    port: 37310,
    localName: 'Zoyrn-Workstation',
    inboxDir: 'E:/Zoyrn_Workspace/LanInbox',
    messageCount: seed.lanMessages.length,
  },
  hostDiagResult: null,
  hostDiagLoading: false,

  mcpConfig: seed.mcpConfig,
  mcpAudits: seed.mcpAudits,

  searchOpen: false,
  previewFileId: null,
  changeQueueOpen: false,
  agentDockOpen: false,
  shortcutHelpOpen: false,
  agentProposals: [],
  toastMessage: null,

  setRoute: (route) => set({ activeRoute: route }),

  toggleNavHidden: (id) => {
    const cur = get().hiddenNavIds;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    try {
      localStorage.setItem(HIDDEN_NAV_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    set({ hiddenNavIds: next });
  },

  reorderNav: (fromId, toId) => {
    if (fromId === toId) return;
    const cur = [...get().navOrder];
    const fromIdx = cur.indexOf(fromId);
    const toIdx = cur.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = cur.splice(fromIdx, 1);
    cur.splice(toIdx, 0, moved);
    try {
      localStorage.setItem(NAV_ORDER_STORAGE_KEY, JSON.stringify(cur));
    } catch {
      /* ignore */
    }
    set({ navOrder: cur });
  },

  resetNavOrder: () => {
    try {
      localStorage.removeItem(NAV_ORDER_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    set({ navOrder: [...DEFAULT_PRIMARY_NAV_ORDER] });
  },

  setSidebarWidth: (width) => {
    const clamped = Math.round(Math.min(360, Math.max(180, width)));
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clamped));
    } catch {
      /* ignore */
    }
    set({ sidebarWidth: clamped });
  },

  setSidebarCollapsed: (collapsed) => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
    set({ sidebarCollapsed: collapsed });
  },

  toggleSidebarCollapsed: () => {
    get().setSidebarCollapsed(!get().sidebarCollapsed);
  },

  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      /* ignore */
    }
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
    }
    set({ theme });
  },

  selectProject: (id) => set({ selectedProjectId: id }),

  createProject: (input) => {
    const id = `proj-${Date.now()}`;
    const cleanRoot = input.rootDir?.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    const defaultRoot = `E:/Work/${input.name.trim().replace(/\s+/g, '_')}`;
    const finalRoot = cleanRoot || defaultRoot;
    const now = new Date().toISOString();
    const next: ProjectDTO = {
      id,
      code: input.code.trim() || `PRJ-${Date.now().toString().slice(-4)}`,
      name: input.name.trim(),
      description: input.description.trim(),
      archetype: input.archetype,
      domainPacks: input.domainPacks,
      rootDir: finalRoot,
      bkEnabled: true,
      bkDir: `${finalRoot}_bk`,
      bkLargeFileMb: 20,
      rootCount: 1,
      pendingChanges: 0,
      updatedAt: now,
    };
    const stdDirs = createStandardDirNodes(id, 'r-1', now);
    set((s) => ({
      projects: [next, ...s.projects],
      files: [...s.files, ...stdDirs],
      selectedProjectId: id,
    }));
    get().showToast(`已创建项目 ${next.code} 并初始化 7 层标准目录骨架（01_Spec ~ 07_Deliverable）`);
  },

  mountProjectDirectory: async (projectId, absDirPath) => {
    const s = get();
    const proj = s.projects.find((p) => p.id === projectId);
    if (!proj) return { ok: false, error: '未找到目标项目' };
    try {
      const res = await invokeMountAndScanDir(proj.code, proj.name, proj.archetype, absDirPath);
      const normRoot = res.rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
      const now = new Date().toISOString();
      set((st) => {
        const otherFiles = st.files.filter((f) => f.projectId !== projectId);
        let nextProjectFiles = st.files.filter((f) => f.projectId === projectId);
        if (res.files && res.files.length > 0) {
          nextProjectFiles = res.files.map((f) => ({ ...f, projectId }));
        } else if (nextProjectFiles.length === 0) {
          nextProjectFiles = [
            ...createStandardDirNodes(projectId, 'r-1', now),
            {
              id: `f-${Date.now()}-1`,
              projectId,
              rootId: 'r-1',
              relPath: '01_Spec/README.md',
              displayAlias: '项目说明文档',
              isDir: false,
              lifecycle: 'living',
              role: 'input_spec',
              size: 512,
              frozenTampered: false,
              hidden: false,
              updatedAt: now,
            },
          ];
        }
        // Guarantee all 7 canonical standard dirs are present while keeping legacy files untouched
        const existingRelSet = new Set(nextProjectFiles.map((f) => f.relPath));
        STANDARD_PROJECT_DIRS.forEach((spec, idx) => {
          if (!existingRelSet.has(spec.dirName)) {
            nextProjectFiles.push({
              id: `d-std-${projectId}-${idx + 1}`,
              projectId,
              rootId: 'r-1',
              relPath: spec.dirName,
              displayAlias: spec.label,
              isDir: true,
              lifecycle: 'living',
              role: spec.defaultRole,
              size: 0,
              frozenTampered: false,
              hidden: false,
              note: spec.description,
              updatedAt: now,
            });
          }
        });
        return {
          projects: st.projects.map((p) =>
            p.id === projectId
              ? { ...p, rootDir: normRoot, bkDir: `${normRoot}_bk`, updatedAt: now }
              : p
          ),
          files: [...otherFiles, ...nextProjectFiles],
        };
      });
      get().showToast(
        `已挂载目录 ${normRoot} 并就绪 01~07 标准目录骨架（扫描 ${res.scannedFiles} 文件，耗时 ${res.elapsedMs}ms）`
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`挂载失败：${msg}`);
      return { ok: false, error: msg };
    }
  },

  syncProjectShadowBk: async (projectId, message = '手动触发 _bk 影子备份') => {
    const s = get();
    const proj = s.projects.find((p) => p.id === projectId);
    if (!proj) return { ok: false, error: '未找到目标项目' };
    const rootDir = proj.rootDir || (proj.bkDir ? proj.bkDir.replace(/_bk$/, '') : `E:/Work/${proj.name}`);
    try {
      const res = await invokeSyncShadowBk(proj.code, proj.name, rootDir, message);
      const now = new Date().toISOString();
      set((st) => ({
        projects: st.projects.map((p) =>
          p.id === projectId
            ? { ...p, bkDir: res.bkDir, lastBkCommit: res.lastCommitHash, updatedAt: now }
            : p
        ),
        changeLogs: [
          {
            id: `cl-${Date.now()}`,
            projectId,
            fileRefId: 'bk-sync',
            relPath: res.bkDir,
            summary: `${message}（同步 ${res.syncedGitFiles} 文件，大文件清单 ${res.manifestLargeFiles} 项）`,
            bkCommitHash: res.lastCommitHash,
            source: 'manual',
            createdAt: now,
          },
          ...st.changeLogs,
        ],
      }));
      get().showToast(`已同步至 ${res.bkDir}（提交 ${res.lastCommitHash}）`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`_bk 同步失败：${msg}`);
      return { ok: false, error: msg };
    }
  },

  resetDemoData: () => {
    try {
      localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const fresh = createSeedData();
    set({
      projects: fresh.projects,
      selectedProjectId: fresh.projects[0]?.id ?? '',
      files: fresh.files,
      fileContents: createSeedFileContents(),
      relations: fresh.relations,
      relationProposals: [],
      selectedFileId: fresh.files.find((f) => !f.isDir)?.id ?? null,
      changeQueue: fresh.changeQueue,
      changeLogs: fresh.changeLogs,
      todos: fresh.todos,
      quickNotes: fresh.quickNotes,
      undoStack: [],
      redoStack: [],
    });
    get().showToast('已重置为初始工程示例数据');
  },

  selectFile: (id) => set({ selectedFileId: id }),
  setMindmapLayout: (mode) => set({ mindmapLayout: mode }),
  setMindmapGroupBy: (groupBy) => set({ mindmapGroupBy: groupBy }),
  setFsSyncEnabled: (enabled) => {
    set({ fsSyncEnabled: enabled });
    get().showToast(enabled ? '已开启导图物理文件控制（新建/移动/移入回收站）' : '已切换为只读浏览模式（保护磁盘文件）');
  },
  toggleCollapseNode: (nodeId) =>
    set((s) => ({
      collapsedNodeIds: s.collapsedNodeIds.includes(nodeId)
        ? s.collapsedNodeIds.filter((id) => id !== nodeId)
        : [...s.collapsedNodeIds, nodeId],
    })),
  setFocusFilter: (mode) => set({ focusFilter: mode }),

  fsCreateDir: async (parentRelPath, folderName) => {
    const s = get();
    if (!s.fsSyncEnabled) {
      return { ok: false, error: '当前处于只读浏览模式，请先开启「物理文件控制」' };
    }
    const cleanName = folderName.trim().replace(/^\/+|\/+$/g, '');
    if (!cleanName) return { ok: false, error: '请输入文件夹名称' };
    const rawPath = parentRelPath ? `${parentRelPath}/${cleanName}` : cleanName;
    const norm = normalizePosixRelPath(rawPath);
    if (!norm.ok) return { ok: false, error: norm.error };
    const skelCheck = validateUnderStandardSkeleton(norm.path, true);
    if (!skelCheck.ok) return { ok: false, error: skelCheck.error };

    const project = s.projects.find((p) => p.id === s.selectedProjectId);
    if (!project) return { ok: false, error: '未选择项目' };
    const exists = s.files.some(
      (f) => f.projectId === project.id && f.relPath.toLowerCase() === norm.path.toLowerCase()
    );
    if (exists) return { ok: false, error: `路径已存在：${norm.path}` };

    try {
      const rootDir =
        project.rootDir || (project.bkDir ? project.bkDir.replace(/_bk$/, '') : `E:/Work/${project.name}`);
      await invokeFsCreateDir(project.id, 'r-1', rootDir, norm.path);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    const now = new Date().toISOString();
    const created: FileNodeDTO = {
      id: `d-${Date.now()}`,
      projectId: project.id,
      rootId: 'r-1',
      relPath: norm.path,
      isDir: true,
      lifecycle: 'living',
      role: inferRoleFromStandardPath(norm.path) ?? 'design_code',
      size: 0,
      frozenTampered: false,
      hidden: false,
      updatedAt: now,
    };
    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      files: [...s.files, created],
      selectedFileId: created.id,
      changeLogs: [
        {
          id: `cl-${Date.now()}`,
          projectId: project.id,
          fileRefId: created.id,
          relPath: created.relPath,
          summary: `导图新建文件夹: ${created.relPath}`,
          source: 'manual',
          createdAt: now,
        },
        ...s.changeLogs,
      ],
    });
    get().showToast(`已新建文件夹：${created.relPath}`);
    return { ok: true };
  },

  fsCreateFile: async (parentRelPath, fileName, content = '') => {
    const s = get();
    if (!s.fsSyncEnabled) {
      return { ok: false, error: '当前处于只读浏览模式，请先开启「物理文件控制」' };
    }
    const cleanName = fileName.trim().replace(/^\/+|\/+$/g, '');
    if (!cleanName) return { ok: false, error: '请输入文件名（如 spec_v3.md）' };
    const rawPath = parentRelPath ? `${parentRelPath}/${cleanName}` : cleanName;
    const norm = normalizePosixRelPath(rawPath);
    if (!norm.ok) return { ok: false, error: norm.error };
    const skelCheck = validateUnderStandardSkeleton(norm.path, false);
    if (!skelCheck.ok) return { ok: false, error: skelCheck.error };

    const project = s.projects.find((p) => p.id === s.selectedProjectId);
    if (!project) return { ok: false, error: '未选择项目' };
    const exists = s.files.some(
      (f) => f.projectId === project.id && f.relPath.toLowerCase() === norm.path.toLowerCase()
    );
    if (exists) return { ok: false, error: `目标文件已存在，已阻止覆盖：${norm.path}` };

    try {
      const rootDir =
        project.rootDir || (project.bkDir ? project.bkDir.replace(/_bk$/, '') : `E:/Work/${project.name}`);
      await invokeFsCreateFile(project.id, 'r-1', rootDir, norm.path, content);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    const now = new Date().toISOString();
    const newFiles: FileNodeDTO[] = [...s.files];
    // Ensure parent folder exists in files list
    const slashIdx = norm.path.lastIndexOf('/');
    if (slashIdx > 0) {
      const parentPath = norm.path.slice(0, slashIdx);
      const hasParent = newFiles.some(
        (f) => f.projectId === project.id && f.relPath.toLowerCase() === parentPath.toLowerCase()
      );
      if (!hasParent) {
        newFiles.push({
          id: `d-${Date.now() - 1}`,
          projectId: project.id,
          rootId: 'r-1',
          relPath: parentPath,
          isDir: true,
          lifecycle: 'living',
          role: inferRoleFromStandardPath(parentPath) ?? 'design_code',
          size: 0,
          frozenTampered: false,
          hidden: false,
          updatedAt: now,
        });
      }
    }

    const created: FileNodeDTO = {
      id: `f-${Date.now()}`,
      projectId: project.id,
      rootId: 'r-1',
      relPath: norm.path,
      isDir: false,
      lifecycle: 'living',
      role:
        inferRoleFromStandardPath(norm.path) ??
        (norm.path.endsWith('.md') ? 'input_spec' : norm.path.endsWith('.cir') ? 'sim_exp' : 'design_code'),
      size: new Blob([content]).size,
      frozenTampered: false,
      hidden: false,
      note: content ? content.slice(0, 80) : undefined,
      updatedAt: now,
    };
    newFiles.push(created);

    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      files: newFiles,
      fileContents: content ? { ...s.fileContents, [created.id]: content } : s.fileContents,
      selectedFileId: created.id,
      changeLogs: [
        {
          id: `cl-${Date.now()}`,
          projectId: project.id,
          fileRefId: created.id,
          relPath: created.relPath,
          summary: `导图新建文件: ${created.relPath}`,
          source: 'manual',
          createdAt: now,
        },
        ...s.changeLogs,
      ],
    });
    get().showToast(`已新建文件：${created.relPath}`);
    return { ok: true };
  },

  fsRenameOrMove: async (fileId, newRawRelPath, forceFrozen = false) => {
    const s = get();
    if (!s.fsSyncEnabled) {
      return { ok: false, error: '当前处于只读浏览模式，请先开启「物理文件控制」' };
    }
    const target = s.files.find((f) => f.id === fileId);
    if (!target) return { ok: false, error: '未找到目标节点' };
    if (isStandardRootDir(target.relPath)) {
      return { ok: false, error: `🔒 标准根目录「${target.relPath}」受规范骨架锁定，禁止重命名或移动` };
    }
    const project = s.projects.find((p) => p.id === target.projectId);
    if (!project) return { ok: false, error: '未找到所属项目' };

    if (!forceFrozen) {
      if (target.lifecycle === 'frozen') {
        return { ok: false, error: '🔒 定稿基线文件已锁定，禁止直接移动或改名，请先解除定稿锁定' };
      }
      if (
        target.isDir &&
        s.files.some(
          (f) =>
            f.projectId === target.projectId &&
            f.lifecycle === 'frozen' &&
            f.relPath.startsWith(`${target.relPath}/`)
        )
      ) {
        return { ok: false, error: '🔒 该文件夹包含定稿基线文件，禁止直接移动或改名' };
      }
    }

    const norm = normalizePosixRelPath(newRawRelPath);
    if (!norm.ok) return { ok: false, error: norm.error };
    if (norm.path === target.relPath) return { ok: true };
    const skelCheck = validateUnderStandardSkeleton(norm.path, false);
    if (!skelCheck.ok) return { ok: false, error: skelCheck.error };

    if (target.isDir && norm.path.startsWith(`${target.relPath}/`)) {
      return { ok: false, error: '不能将文件夹移动到自身子目录内' };
    }

    const caseOnly = target.relPath.toLowerCase() === norm.path.toLowerCase();
    const conflict = s.files.some(
      (f) =>
        f.projectId === target.projectId &&
        f.id !== target.id &&
        f.relPath.toLowerCase() === norm.path.toLowerCase()
    );
    if (conflict && !caseOnly) {
      return { ok: false, error: `目标路径已存在，无法覆盖：${norm.path}` };
    }

    try {
      const rootDir =
        project.rootDir || (project.bkDir ? project.bkDir.replace(/_bk$/, '') : `E:/Work/${project.name}`);
      await invokeFsRenameOrMove(project.id, rootDir, target.id, norm.path, forceFrozen);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    const now = new Date().toISOString();
    const oldPrefix = `${target.relPath}/`;
    const newRole = inferRoleFromStandardPath(norm.path);
    let cascaded = 0;
    const nextFiles = s.files.map((f) => {
      if (f.id === target.id) {
        return { ...f, relPath: norm.path, role: newRole ?? f.role, updatedAt: now };
      }
      if (target.isDir && f.projectId === target.projectId && f.relPath.startsWith(oldPrefix)) {
        cascaded += 1;
        const childPath = `${norm.path}/${f.relPath.slice(oldPrefix.length)}`;
        return {
          ...f,
          relPath: childPath,
          role: inferRoleFromStandardPath(childPath) ?? f.role,
          updatedAt: now,
        };
      }
      return f;
    });

    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      files: nextFiles,
      changeLogs: [
        {
          id: `cl-${Date.now()}`,
          projectId: project.id,
          fileRefId: target.id,
          relPath: norm.path,
          summary: `导图移动/重命名: ${target.relPath} → ${norm.path}${cascaded > 0 ? `（含 ${cascaded} 个子项）` : ''}`,
          source: 'manual',
          createdAt: now,
        },
        ...s.changeLogs,
      ],
    });
    get().showToast(
      `已移动至 ${norm.path}${cascaded > 0 ? `（${cascaded} 个子项路径同步更新，关系边不断链）` : ''}`
    );
    return { ok: true };
  },

  fsDeleteToTrash: async (fileId, forceFrozen = false) => {
    const s = get();
    if (!s.fsSyncEnabled) {
      return { ok: false, error: '当前处于只读浏览模式，请先开启「物理文件控制」' };
    }
    const target = s.files.find((f) => f.id === fileId);
    if (!target) return { ok: false, error: '未找到目标节点' };
    if (isStandardRootDir(target.relPath)) {
      return { ok: false, error: `🔒 标准根目录「${target.relPath}」受规范骨架保护，禁止删除` };
    }
    const project = s.projects.find((p) => p.id === target.projectId);
    if (!project) return { ok: false, error: '未找到所属项目' };

    if (!forceFrozen) {
      if (target.lifecycle === 'frozen') {
        return { ok: false, error: '🔒 定稿基线文件已锁定，禁止删除，请先将文件活性切回「活文件」或解锁' };
      }
      if (
        target.isDir &&
        s.files.some(
          (f) =>
            f.projectId === target.projectId &&
            f.lifecycle === 'frozen' &&
            f.relPath.startsWith(`${target.relPath}/`)
        )
      ) {
        return { ok: false, error: '🔒 该文件夹包含定稿基线文件，禁止删除' };
      }
    }

    try {
      const rootDir =
        project.rootDir || (project.bkDir ? project.bkDir.replace(/_bk$/, '') : `E:/Work/${project.name}`);
      await invokeFsDeleteToTrash(project.id, rootDir, target.id, forceFrozen);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    const oldPrefix = `${target.relPath}/`;
    const removedIds = new Set<string>([target.id]);
    if (target.isDir) {
      s.files.forEach((f) => {
        if (f.projectId === target.projectId && f.relPath.startsWith(oldPrefix)) {
          removedIds.add(f.id);
        }
      });
    }

    const now = new Date().toISOString();
    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    const remainingFiles = s.files.filter((f) => !removedIds.has(f.id));
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      files: remainingFiles,
      relations: s.relations.filter((r) => !removedIds.has(r.sourceRefId) && !removedIds.has(r.targetRefId)),
      selectedFileId: removedIds.has(s.selectedFileId ?? '')
        ? remainingFiles.find((f) => f.projectId === project.id && !f.isDir)?.id ?? null
        : s.selectedFileId,
      changeLogs: [
        {
          id: `cl-${Date.now()}`,
          projectId: project.id,
          fileRefId: target.id,
          relPath: target.relPath,
          summary: `导图移入回收站: ${target.relPath}${removedIds.size > 1 ? `（含 ${removedIds.size - 1} 个子项）` : ''}`,
          source: 'manual',
          createdAt: now,
        },
        ...s.changeLogs,
      ],
    });
    get().showToast(`已将 ${target.relPath} 移入系统回收站`);
    return { ok: true };
  },

  updateFileMeta: (fileId, patch) => {
    const s = get();
    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      files: s.files.map((f) => (f.id === fileId ? { ...f, ...patch, updatedAt: new Date().toISOString() } : f)),
    });
  },

  toggleHideSelectedFile: () => {
    const { selectedFileId, files, updateFileMeta } = get();
    if (!selectedFileId) return;
    const f = files.find((x) => x.id === selectedFileId);
    if (!f) return;
    updateFileMeta(selectedFileId, { hidden: !f.hidden });
  },

  addRelation: (sourceId, targetId, type, label) => {
    if (sourceId === targetId) return;
    const s = get();
    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    const rel: FileRelationDTO = {
      id: `rel-${Date.now()}`,
      projectId: s.selectedProjectId,
      sourceRefId: sourceId,
      targetRefId: targetId,
      relationType: type,
      label: label.trim() || type,
    };
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      relations: [...s.relations, rel],
    });
  },

  setAiLinkOptIn: (enabled) => set({ aiLinkOptIn: enabled }),

  discoverRelations: async (includeAi) => {
    const s = get();
    const project = s.projects.find((p) => p.id === s.selectedProjectId);
    if (!project) return [];
    set({ discoveringRelations: true });
    try {
      const rootDir =
        project.rootDir || (project.bkDir ? project.bkDir.replace(/_bk$/, '') : `E:/Work/${project.name}`);
      const projFiles = s.files.filter((f) => f.projectId === project.id);
      const projRels = s.relations.filter((r) => r.projectId === project.id);
      const proposals = await invokeDiscoverDocumentRelations(
        project.id,
        rootDir,
        includeAi,
        projFiles,
        s.fileContents,
        projRels
      );
      set({ relationProposals: proposals, discoveringRelations: false });
      get().showToast(
        proposals.length > 0
          ? `发现 ${proposals.length} 条文档关联建议，请勾选确认后写入导图`
          : '未发现新的未建连线文档关联'
      );
      return proposals;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ discoveringRelations: false });
      get().showToast(`关联扫描失败：${msg}`);
      return [];
    }
  },

  acceptRelationProposals: (ids) => {
    const s = get();
    const idSet = new Set(ids);
    const chosen = s.relationProposals.filter((p) => idSet.has(p.id));
    if (chosen.length === 0) return;
    const existingPairs = new Set(s.relations.map((r) => `${r.sourceRefId}->${r.targetRefId}`));
    const now = new Date().toISOString();
    const added: FileRelationDTO[] = [];
    chosen.forEach((p, idx) => {
      const key = `${p.sourceRefId}->${p.targetRefId}`;
      if (!existingPairs.has(key) && p.sourceRefId !== p.targetRefId) {
        existingPairs.add(key);
        added.push({
          id: `rel-prop-${Date.now()}-${idx}`,
          projectId: s.selectedProjectId,
          sourceRefId: p.sourceRefId,
          targetRefId: p.targetRefId,
          relationType: p.relationType,
          label: p.label,
        });
      }
    });
    const snapshot: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      undoStack: [...s.undoStack.slice(-29), snapshot],
      redoStack: [],
      relations: [...s.relations, ...added],
      relationProposals: s.relationProposals.filter((p) => !idSet.has(p.id)),
      changeLogs: [
        {
          id: `cl-${Date.now()}`,
          projectId: s.selectedProjectId,
          fileRefId: added[0]?.sourceRefId ?? 'relations',
          relPath: chosen.map((c) => c.sourceRelPath).join(', '),
          summary: `采纳 ${added.length} 条文档双链/AI关联建议`,
          source: chosen.some((c) => c.origin === 'ai_inferred') ? 'agent' : 'manual',
          createdAt: now,
        },
        ...s.changeLogs,
      ],
    });
    get().showToast(`已采纳 ${added.length} 条文档关联并绘制至思维导图`);
  },

  dismissRelationProposal: (id) =>
    set((s) => ({ relationProposals: s.relationProposals.filter((p) => p.id !== id) })),

  clearRelationProposals: () => set({ relationProposals: [] }),

  undoMindmap: () => {
    const s = get();
    if (s.undoStack.length === 0) return;
    const prev = s.undoStack[s.undoStack.length - 1];
    const current: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      files: prev.files,
      relations: prev.relations,
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, current],
    });
  },

  redoMindmap: () => {
    const s = get();
    if (s.redoStack.length === 0) return;
    const next = s.redoStack[s.redoStack.length - 1];
    const current: MindmapSnapshot = { files: s.files, relations: s.relations };
    set({
      files: next.files,
      relations: next.relations,
      redoStack: s.redoStack.slice(0, -1),
      undoStack: [...s.undoStack, current],
    });
  },

  commitChangeItem: (queueId, summary, source = 'manual') => {
    const s = get();
    const item = s.changeQueue.find((q) => q.id === queueId);
    if (!item || !summary.trim()) return;
    const hash = Math.random().toString(16).slice(2, 9);
    const log: ChangeLogDTO = {
      id: `cl-${Date.now()}`,
      projectId: item.projectId,
      fileRefId: item.fileRefId,
      relPath: item.relPath,
      summary: summary.trim(),
      bkCommitHash: hash,
      source,
      createdAt: new Date().toISOString(),
    };
    set({
      changeQueue: s.changeQueue.map((q) => (q.id === queueId ? { ...q, status: 'committed' } : q)),
      changeLogs: [log, ...s.changeLogs],
      projects: s.projects.map((p) =>
        p.id === item.projectId ? { ...p, pendingChanges: Math.max(0, p.pendingChanges - 1) } : p
      ),
    });
    get().showToast(`已写入变更日志并提交至 _bk (${hash})`);
  },

  addTodo: (title, projectId, fileRefId) => {
    if (!title.trim()) return;
    const f = get().files.find((x) => x.id === fileRefId);
    const todo: TodoDTO = {
      id: `t-${Date.now()}`,
      projectId: projectId ?? get().selectedProjectId,
      fileRefId,
      fileRelPath: f?.relPath,
      title: title.trim(),
      note: '',
      done: false,
      priority: 2,
      important: false,
      tags: [],
    };
    set((s) => ({ todos: [todo, ...s.todos] }));
  },

  toggleTodoDone: (todoId) =>
    set((s) => ({
      todos: s.todos.map((t) => (t.id === todoId ? { ...t, done: !t.done } : t)),
    })),

  placeDeskItem: (deskId, projectId, mode) => {
    set((s) => ({
      deskItems: s.deskItems.map((d) =>
        d.id === deskId
          ? {
              ...d,
              status: 'placed',
              placedMode: mode,
              projectId,
              placedTo: mode === 'move' ? `03_inbox/${d.name}` : d.absPath,
            }
          : d
      ),
    }));
    get().showToast(mode === 'move' ? '已规范移动并归位至项目' : '已建立引用归位（原文件原地不动）');
  },

  addLibraryItem: (item) => {
    set((s) => ({ libraryItems: [{ ...item, id: `lib-${Date.now()}-${Math.random().toString(16).slice(2, 6)}` }, ...s.libraryItems] }));
    get().showToast(`已录入资料：${item.title}`);
  },

  setLibraryDir: async (newDir, migrateFiles) => {
    const clean = newDir.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (!clean) return { ok: false, error: '请输入有效的资料库目录路径' };
    const oldDir = get().libraryDir;
    if (clean === oldDir) return { ok: true };
    try {
      let movedNote = '';
      if (migrateFiles) {
        const res = await invokeMigrateWorkspaceDir(oldDir, clean);
        movedNote = `（已自动迁移 ${res.movedFiles} 个文件，跳过重名 ${res.skippedExisting} 个）`;
      }
      set((s) => ({
        libraryDir: clean,
        libraryItems: s.libraryItems.map((item) =>
          item.filePath && item.filePath.startsWith(oldDir)
            ? { ...item, filePath: `${clean}${item.filePath.slice(oldDir.length)}` }
            : item
        ),
      }));
      get().showToast(`资料库目录已更改为 ${clean}${movedNote}`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`迁移失败：${msg}`);
      return { ok: false, error: msg };
    }
  },

  scanLibraryDirNow: async () => {
    const dir = get().libraryDir;
    try {
      const scanned = await invokeScanLibraryDir(dir);
      const existing = get().libraryItems;
      const toAdd: LibraryItemDTO[] = [];
      scanned.forEach((entry, idx) => {
        const fullPath = `${dir}/${entry.relPath}`;
        const dup = existing.some(
          (x) =>
            (x.filePath && x.filePath.toLowerCase() === fullPath.toLowerCase()) ||
            (x.code.toLowerCase() === entry.code.toLowerCase() && x.title.toLowerCase() === entry.title.toLowerCase())
        );
        if (!dup) {
          toAdd.push({
            id: `lib-scan-${Date.now()}-${idx}`,
            category: entry.category,
            code: entry.code,
            title: entry.title,
            vendorOrSource: `目录扫描 (${entry.relPath})`,
            status: 'active',
            tags: entry.tags,
            filePath: fullPath,
            note: '',
          });
        }
      });
      if (toAdd.length > 0) {
        set((s) => ({ libraryItems: [...toAdd, ...s.libraryItems] }));
      }
      get().showToast(
        toAdd.length > 0
          ? `资料库按需扫描完成：新增 ${toAdd.length} 份资料（自动提取编号与标签）`
          : `资料库按需扫描完成：目录 ${dir} 无新增资料`
      );
      return { ok: true, added: toAdd.length };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`扫描资料库失败：${msg}`);
      return { ok: false, added: 0, error: msg };
    }
  },

  addKnowledgeDoc: (title, content = '# 新建笔记\n\n', filePath) => {
    const id = `doc-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const now = new Date().toISOString();
    const doc: KnowledgeDocDTO = {
      id,
      projectId: get().selectedProjectId,
      title: title.trim() || '未命名工程笔记',
      filePath,
      content,
      snapshots: [],
      updatedAt: now,
    };
    set((s) => ({ knowledgeDocs: [doc, ...s.knowledgeDocs] }));
    get().showToast(`已新建知识库文档：${doc.title}`);
    return id;
  },

  updateKnowledgeDoc: (docId, content) =>
    set((s) => ({
      knowledgeDocs: s.knowledgeDocs.map((d) =>
        d.id === docId ? { ...d, content, updatedAt: new Date().toISOString() } : d
      ),
    })),

  snapshotKnowledgeDoc: (docId, name) =>
    set((s) => ({
      knowledgeDocs: s.knowledgeDocs.map((d) =>
        d.id === docId
          ? {
              ...d,
              snapshots: [
                { id: `snap-${Date.now()}`, name: name.trim() || '版本快照', content: d.content, createdAt: new Date().toISOString() },
                ...d.snapshots,
              ],
            }
          : d
      ),
    })),

  restoreKnowledgeDoc: (docId, snapId) =>
    set((s) => ({
      knowledgeDocs: s.knowledgeDocs.map((d) => {
        if (d.id !== docId) return d;
        const snap = d.snapshots.find((x) => x.id === snapId);
        return snap ? { ...d, content: snap.content, updatedAt: new Date().toISOString() } : d;
      }),
    })),

  setKnowledgeDir: async (newDir, migrateFiles) => {
    const clean = newDir.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (!clean) return { ok: false, error: '请输入有效的知识库目录路径' };
    const oldDir = get().knowledgeDir;
    if (clean === oldDir) return { ok: true };
    try {
      let movedNote = '';
      if (migrateFiles) {
        const res = await invokeMigrateWorkspaceDir(oldDir, clean);
        movedNote = `（已自动迁移 ${res.movedFiles} 份文档，跳过重名 ${res.skippedExisting} 份）`;
      }
      set((s) => ({
        knowledgeDir: clean,
        knowledgeDocs: s.knowledgeDocs.map((d) =>
          d.filePath && d.filePath.startsWith(oldDir)
            ? { ...d, filePath: `${clean}${d.filePath.slice(oldDir.length)}` }
            : d
        ),
      }));
      get().showToast(`知识库目录已更改为 ${clean}${movedNote}`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`知识库迁移失败：${msg}`);
      return { ok: false, error: msg };
    }
  },

  scanKnowledgeDirNow: async () => {
    const dir = get().knowledgeDir;
    try {
      const scanned = await invokeScanKnowledgeDir(dir);
      const existing = get().knowledgeDocs;
      const now = new Date().toISOString();
      const toAdd: KnowledgeDocDTO[] = [];
      scanned.forEach((entry, idx) => {
        const fullPath = `${dir}/${entry.relPath}`;
        const dup = existing.some(
          (d) =>
            (d.filePath && d.filePath.toLowerCase() === fullPath.toLowerCase()) ||
            d.title.toLowerCase() === entry.title.toLowerCase()
        );
        if (!dup) {
          toAdd.push({
            id: `doc-scan-${Date.now()}-${idx}`,
            projectId: get().selectedProjectId,
            title: entry.title,
            filePath: fullPath,
            content: entry.content,
            snapshots: [],
            updatedAt: now,
          });
        }
      });
      if (toAdd.length > 0) {
        set((s) => ({ knowledgeDocs: [...toAdd, ...s.knowledgeDocs] }));
      }
      get().showToast(
        toAdd.length > 0
          ? `知识库按需扫描完成：导入 ${toAdd.length} 篇 Markdown 文档`
          : `知识库按需扫描完成：目录 ${dir} 无新增文档`
      );
      return { ok: true, added: toAdd.length };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`扫描知识库失败：${msg}`);
      return { ok: false, added: 0, error: msg };
    }
  },

  addQuickNote: (content, color) => {
    if (!content.trim()) return;
    set((s) => ({
      quickNotes: [
        {
          id: `qn-${Date.now()}`,
          content: content.trim(),
          color,
          pinned: false,
          projectId: s.selectedProjectId,
          updatedAt: new Date().toISOString(),
        },
        ...s.quickNotes,
      ],
    }));
  },

  convertQuickNoteToTodo: (noteId) => {
    const n = get().quickNotes.find((x) => x.id === noteId);
    if (!n) return;
    const firstLine = n.content.split('\n')[0] || '随手记任务';
    get().addTodo(firstLine, n.projectId);
    get().showToast('已将随手记转为待办任务');
  },

  addContact: (c) => {
    const id = `c-${Date.now()}`;
    set((s) => ({
      contacts: [{ ...c, id }, ...s.contacts],
      selectedContactId: id,
    }));
  },

  selectContact: (id) => set({ selectedContactId: id }),

  detectLocalNics: async () => {
    try {
      const nics = await invokeDetectLocalNics();
      set({ localNics: nics });
      return nics;
    } catch {
      return get().localNics;
    }
  },

  setAutoImportLanHosts: (enabled) => set({ autoImportLanHosts: enabled }),

  setAllowCustomIntranet: (enabled) => set({ allowCustomIntranet: enabled }),

  runLanScan: async (cidr, ports) => {
    set({ lanScanning: true, lanError: null });
    try {
      const localNicCidrs = get().localNics.map((n) => n.cidr);
      const hosts = await invokeLanScan(cidr, ports, get().allowCustomIntranet, localNicCidrs);
      set({ lanHosts: hosts, lanScanning: false });

      if (get().autoImportLanHosts && hosts.length > 0) {
        const cur = [...get().contacts];
        let added = 0;
        let updated = 0;
        hosts.forEach((h, idx) => {
          const matchIdx = cur.findIndex(
            (c) => (c.lanIp && c.lanIp === h.ip) || (h.mac && c.lanMac && c.lanMac.toUpperCase() === h.mac.toUpperCase())
          );
          if (matchIdx >= 0) {
            cur[matchIdx] = {
              ...cur[matchIdx],
              lanIp: h.ip,
              lanMac: h.mac || cur[matchIdx].lanMac,
              lanHostname: h.hostname || cur[matchIdx].lanHostname,
              lanVendor: h.vendor || cur[matchIdx].lanVendor,
            };
            updated += 1;
          } else {
            cur.unshift({
              id: `c-lan-${Date.now()}-${idx}`,
              orgName: h.vendor ? `内网发现 (${h.vendor})` : '内网发现主机',
              orgKind: 'internal',
              name: h.hostname || h.ip,
              role: `LAN 主机 · 端口 ${(h.openPorts ?? []).join(',') || 'ARP在线'}`,
              phone: '',
              email: '',
              lanIp: h.ip,
              lanMac: h.mac,
              lanHostname: h.hostname,
              lanVendor: h.vendor,
            });
            added += 1;
          }
        });
        set({ contacts: cur });
        get().showToast(`内网检索完成（${hosts.length} 台）：自动新增 ${added} 条、更新 ${updated} 条至通讯录`);
      }
    } catch (err) {
      set({
        lanScanning: false,
        lanError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  diagnoseLanHost: async (ip, ports) => {
    set({ hostDiagLoading: true, hostDiagResult: null });
    try {
      const res = await invokeDiagnoseLanHost(ip, ports);
      set({ hostDiagResult: res, hostDiagLoading: false });
      get().showToast(`主机 ${res.ip} 诊断完成：${res.reachable ? '可达' : '不可达'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({
        hostDiagLoading: false,
        hostDiagResult: {
          ip: ip.trim(),
          reachable: false,
          openPorts: [],
          rawSummary: msg,
        },
      });
    }
  },

  refreshLanMessages: async () => {
    try {
      const [status, polled] = await Promise.all([invokeLanMessengerStatus(), invokeLanPollMessages()]);
      set((s) => {
        const existingIds = new Set(s.lanMessages.map((m) => m.id));
        const merged = [...s.lanMessages];
        polled.forEach((m) => {
          if (!existingIds.has(m.id)) merged.push(m);
        });
        return { lanMessengerStatus: status, lanMessages: merged };
      });
    } catch {
      /* ignore */
    }
  },

  sendLanTextMessage: async (peerIp, peerName, body, useIpmsgUdp = false, targetPort = 37310) => {
    const cleanBody = body.trim();
    const cleanIp = peerIp.trim();
    if (!cleanIp) return { ok: false, error: '该联系人未配置内网 IP，无法直连发送' };
    if (!cleanBody) return { ok: false, error: '请输入要发送的消息内容' };
    try {
      const sender = get().lanMessengerStatus.localName || 'Zoyrn-Workstation';
      const rec = await invokeLanSendText(cleanIp, targetPort, sender, cleanBody, useIpmsgUdp);
      const enriched: LanMessageDTO = { ...rec, peerName: peerName || cleanIp };
      set((s) => ({ lanMessages: [...s.lanMessages, enriched] }));
      get().showToast(
        useIpmsgUdp
          ? `已通过 IPOP/飞鸽 UDP 2425 发送消息至 ${peerName} (${cleanIp})`
          : `已发送内网消息至 ${peerName} (${cleanIp})`
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`消息发送失败：${msg}`);
      return { ok: false, error: msg };
    }
  },

  sendLanFileMessage: async (
    peerIp,
    peerName,
    localFilePath,
    fileName,
    fileSize,
    note = '',
    targetPort = 37310
  ) => {
    const cleanIp = peerIp.trim();
    if (!cleanIp) return { ok: false, error: '该联系人未配置内网 IP，无法直传文件' };
    if (!fileName.trim()) return { ok: false, error: '请选择要发送的文件' };
    try {
      const sender = get().lanMessengerStatus.localName || 'Zoyrn-Workstation';
      const rec = await invokeLanSendFile(
        cleanIp,
        targetPort,
        sender,
        localFilePath,
        fileName,
        fileSize,
        note
      );
      const enriched: LanMessageDTO = { ...rec, peerName: peerName || cleanIp };
      set((s) => ({ lanMessages: [...s.lanMessages, enriched] }));
      get().showToast(`已直传文件「${fileName}」至 ${peerName} (${cleanIp})`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      get().showToast(`文件发送失败：${msg}`);
      return { ok: false, error: msg };
    }
  },

  placeLanFileToProject: async (msgId, projectId, targetStdDir) => {
    const s = get();
    const msg = s.lanMessages.find((m) => m.id === msgId);
    if (!msg || !msg.fileName) return { ok: false, error: '未找到待归位的内网文件' };
    const proj = s.projects.find((p) => p.id === projectId);
    if (!proj) return { ok: false, error: '未找到目标项目' };

    const relPath = `${targetStdDir}/${msg.fileName}`;
    const skelCheck = validateUnderStandardSkeleton(relPath, false);
    if (!skelCheck.ok) return { ok: false, error: skelCheck.error };

    try {
      const rootDir =
        proj.rootDir || (proj.bkDir ? proj.bkDir.replace(/_bk$/, '') : `E:/Work/${proj.name}`);
      await invokePlaceReceivedLanFile(
        proj.id,
        'r-1',
        rootDir,
        msg.filePath || msg.fileName,
        targetStdDir
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      get().showToast(`归位失败：${errMsg}`);
      return { ok: false, error: errMsg };
    }

    const now = new Date().toISOString();
    const created: FileNodeDTO = {
      id: `f-lan-${Date.now()}`,
      projectId: proj.id,
      rootId: 'r-1',
      relPath,
      displayAlias: msg.fileName,
      isDir: false,
      lifecycle: 'living',
      role: inferRoleFromStandardPath(relPath) ?? 'reference',
      size: msg.fileSize ?? 0,
      frozenTampered: false,
      hidden: false,
      note: `来自内网 ${msg.peerName} (${msg.peerIp})：${msg.body || '直传文件'}`,
      updatedAt: now,
    };
    set((st) => ({
      files: [...st.files, created],
      lanMessages: st.lanMessages.map((m) =>
        m.id === msgId ? { ...m, placedTarget: `${proj.code} / ${relPath}` } : m
      ),
      changeLogs: [
        {
          id: `cl-${Date.now()}`,
          projectId: proj.id,
          fileRefId: created.id,
          relPath,
          summary: `内网接收文件一键归位：${relPath}（来自 ${msg.peerName}）`,
          source: 'manual',
          createdAt: now,
        },
        ...st.changeLogs,
      ],
    }));
    get().showToast(`已规范归位至 ${proj.code} / ${relPath}`);
    return { ok: true };
  },

  saveLanFileToDesk: (msgId) => {
    const s = get();
    const msg = s.lanMessages.find((m) => m.id === msgId);
    if (!msg || !msg.fileName) return;
    const now = new Date().toISOString();
    const deskItem: DeskItemDTO = {
      id: `desk-lan-${Date.now()}`,
      absPath: msg.filePath || `E:/Zoyrn_Workspace/LanInbox/${msg.fileName}`,
      name: msg.fileName,
      size: msg.fileSize ?? 0,
      source: 'folder',
      status: 'new',
      receivedAt: now,
    };
    set((st) => ({
      deskItems: [deskItem, ...st.deskItems],
      lanMessages: st.lanMessages.map((m) =>
        m.id === msgId ? { ...m, placedTarget: '案头收件箱' } : m
      ),
    }));
    get().showToast(`已将「${msg.fileName}」转存至案头收件箱`);
  },

  bindLanHostToContact: (host, contactId) => {
    const s = get();
    if (contactId) {
      set({
        contacts: s.contacts.map((c) =>
          c.id === contactId
            ? {
                ...c,
                lanIp: host.ip,
                lanMac: host.mac,
                lanHostname: host.hostname,
                lanVendor: host.vendor,
              }
            : c
        ),
      });
    } else {
      const created: ContactDTO = {
        id: `c-${Date.now()}`,
        orgName: host.vendor ? `内网设备 (${host.vendor})` : '内网发现主机',
        orgKind: 'internal',
        name: host.hostname || host.ip,
        role: `LAN 主机 · 端口 ${(host.openPorts ?? []).join(',') || '无'}`,
        phone: '',
        email: '',
        lanIp: host.ip,
        lanMac: host.mac,
        lanHostname: host.hostname,
        lanVendor: host.vendor,
      };
      set({ contacts: [created, ...s.contacts] });
    }
    get().showToast(`已将内网主机 ${host.ip} 录入通讯录`);
  },

  setMcpMode: (mode) => set((s) => ({ mcpConfig: { ...s.mcpConfig, mode } })),

  rotateMcpToken: () => {
    const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    set((s) => ({ mcpConfig: { ...s.mcpConfig, token: hex } }));
    get().showToast('已轮换本地 MCP Bearer Token');
  },

  undoMcpAudit: (auditId) => {
    const s = get();
    const aud = s.mcpAudits.find((a) => a.id === auditId);
    if (!aud || aud.status === 'undone') return;
    set({
      mcpAudits: s.mcpAudits.map((a) => (a.id === auditId ? { ...a, status: 'undone' } : a)),
      todos: aud.targetTable === 'todos' ? s.todos.filter((t) => t.id !== aud.targetId) : s.todos,
    });
    get().showToast(`已撤销写操作：${aud.toolName}`);
  },

  setSearchOpen: (open) => set({ searchOpen: open }),
  setPreviewFileId: (fileId) => set({ previewFileId: fileId }),
  setChangeQueueOpen: (open) => set({ changeQueueOpen: open }),
  setAgentDockOpen: (open) => set({ agentDockOpen: open }),
  setShortcutHelpOpen: (open) => set({ shortcutHelpOpen: open }),

  generateAgentProposal: (action) => {
    const s = get();
    if (action === 'summarize_change') {
      const pending = s.changeQueue.find((q) => q.status === 'pending');
      if (!pending) {
        get().showToast('当前没有待记变更条目');
        return;
      }
      const prop: AgentProposal = {
        id: `prop-${Date.now()}`,
        kind: 'change_summary',
        title: `总结变更：${pending.relPath}`,
        payload: '增加 22uF MLCC 后 3.3V 纹波由 18.4mV 降至 11.2mV，满足 ADC 模拟供电指标',
        targetId: pending.id,
      };
      set({ agentProposals: [prop, ...s.agentProposals] });
    } else {
      const prop: AgentProposal = {
        id: `prop-${Date.now()}`,
        kind: 'todo',
        title: '建议拆分待办任务',
        payload: '整理 RevB 电源实测波形并补充至论文实验章节',
      };
      set({ agentProposals: [prop, ...s.agentProposals] });
    }
  },

  applyAgentProposal: (proposalId) => {
    const s = get();
    const p = s.agentProposals.find((x) => x.id === proposalId);
    if (!p) return;
    if (p.kind === 'change_summary' && p.targetId) {
      get().commitChangeItem(p.targetId, p.payload, 'agent');
    } else if (p.kind === 'todo') {
      const todoId = `t-${Date.now()}`;
      set((st) => ({
        todos: [
          {
            id: todoId,
            projectId: st.selectedProjectId,
            title: p.payload,
            note: '由浮动 Agent 小窗建议并确认应用',
            done: false,
            priority: 2,
            important: false,
            tags: ['agent'],
          },
          ...st.todos,
        ],
        mcpAudits: [
          {
            id: `aud-${Date.now()}`,
            actor: 'agent',
            toolName: 'agent_dock_add_todo',
            targetTable: 'todos',
            targetId: todoId,
            summary: p.payload,
            status: 'applied',
            createdAt: new Date().toISOString(),
          },
          ...st.mcpAudits,
        ],
      }));
      get().showToast('已应用 Agent 提案并记入可撤销审计日志');
    }
    set((st) => ({ agentProposals: st.agentProposals.filter((x) => x.id !== proposalId) }));
  },

  searchGlobal: (query) => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const s = get();
    const hits: SearchHitDTO[] = [];
    s.projects.forEach((p) => {
      if (`${p.code} ${p.name} ${p.description}`.toLowerCase().includes(q)) {
        hits.push({ entityType: '项目', entityId: p.id, title: `${p.code} ${p.name}`, snippet: p.description, route: 'projects' });
      }
    });
    s.files.forEach((f) => {
      if (`${f.relPath} ${f.displayAlias ?? ''} ${f.note ?? ''}`.toLowerCase().includes(q)) {
        hits.push({ entityType: '文件', entityId: f.id, title: f.displayAlias || f.relPath, snippet: f.note || f.relPath, route: 'mindmap' });
      }
    });
    s.todos.forEach((t) => {
      if (`${t.title} ${t.note}`.toLowerCase().includes(q)) {
        hits.push({ entityType: '待办', entityId: t.id, title: t.title, snippet: t.note, route: 'todos' });
      }
    });
    s.knowledgeDocs.forEach((d) => {
      if (`${d.title} ${d.content}`.toLowerCase().includes(q)) {
        hits.push({ entityType: '知识库', entityId: d.id, title: d.title, snippet: d.content.slice(0, 80), route: 'knowledge' });
      }
    });
    s.libraryItems.forEach((l) => {
      if (`${l.code} ${l.title} ${l.vendorOrSource}`.toLowerCase().includes(q)) {
        hits.push({ entityType: '资料库', entityId: l.id, title: `${l.code} ${l.title}`, snippet: l.vendorOrSource, route: 'library' });
      }
    });
    s.contacts.forEach((c) => {
      if (`${c.name} ${c.orgName} ${c.lanIp ?? ''} ${c.lanHostname ?? ''}`.toLowerCase().includes(q)) {
        hits.push({ entityType: '通讯录', entityId: c.id, title: `${c.name} (${c.orgName})`, snippet: c.lanIp || c.role, route: 'contacts' });
      }
    });
    return hits;
  },

  showToast: (msg) => {
    set({ toastMessage: msg });
    setTimeout(() => {
      if (get().toastMessage === msg) set({ toastMessage: null });
    }, 2800);
  },
}));

// Persist workspace edits cleanly across browser reloads (no-op when localStorage unavailable)
useZoyrnStore.subscribe((state) => {
  try {
    const payload: PersistedWorkspace = {
      projects: state.projects,
      files: state.files,
      relations: state.relations,
      fileContents: state.fileContents,
      todos: state.todos,
      quickNotes: state.quickNotes,
      changeLogs: state.changeLogs,
      libraryItems: state.libraryItems,
      knowledgeDocs: state.knowledgeDocs,
      contacts: state.contacts,
      libraryDir: state.libraryDir,
      knowledgeDir: state.knowledgeDir,
      autoImportLanHosts: state.autoImportLanHosts,
      allowCustomIntranet: state.allowCustomIntranet,
      lanMessages: state.lanMessages,
    };
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage quota or SSR/test environment */
  }
});
