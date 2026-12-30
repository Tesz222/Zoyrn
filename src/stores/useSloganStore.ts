import { create } from 'zustand';
import { createSeedData, invokeLanScan } from '../lib/ipc';
import type {
  ChangeLogDTO,
  ChangeQueueDTO,
  ContactDTO,
  DeskItemDTO,
  FileLifecycle,
  FileNodeDTO,
  FileRelationDTO,
  FileRole,
  KnowledgeDocDTO,
  LanHostDTO,
  LibraryItemDTO,
  McpAuditDTO,
  NavRouteId,
  PrimaryNavId,
  ProjectDTO,
  QuickNoteDTO,
  RelationType,
  SearchHitDTO,
  TodoDTO,
} from '../types/slogan';
import type { MindmapLayoutMode } from '../features/mindmap/layout';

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

const HIDDEN_NAV_STORAGE_KEY = 'slogan_hidden_nav_v1';
const THEME_STORAGE_KEY = 'slogan_theme_v1';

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

interface SloganState {
  activeRoute: NavRouteId;
  navOrder: PrimaryNavId[];
  hiddenNavIds: PrimaryNavId[];
  theme: 'light' | 'dark';

  projects: ProjectDTO[];
  selectedProjectId: string;
  files: FileNodeDTO[];
  relations: FileRelationDTO[];
  selectedFileId: string | null;
  mindmapLayout: MindmapLayoutMode;
  focusFilter: FocusFilterMode;
  undoStack: MindmapSnapshot[];
  redoStack: MindmapSnapshot[];

  changeQueue: ChangeQueueDTO[];
  changeLogs: ChangeLogDTO[];
  todos: TodoDTO[];
  deskItems: DeskItemDTO[];
  libraryItems: LibraryItemDTO[];
  knowledgeDocs: KnowledgeDocDTO[];
  quickNotes: QuickNoteDTO[];
  contacts: ContactDTO[];
  lanHosts: LanHostDTO[];
  lanScanning: boolean;
  lanError: string | null;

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
  setTheme: (theme: 'light' | 'dark') => void;
  selectProject: (id: string) => void;
  createProject: (input: {
    code: string;
    name: string;
    description: string;
    archetype: string;
    domainPacks: string[];
  }) => void;
  selectFile: (id: string | null) => void;
  setMindmapLayout: (mode: MindmapLayoutMode) => void;
  setFocusFilter: (mode: FocusFilterMode) => void;
  updateFileMeta: (
    fileId: string,
    patch: { lifecycle?: FileLifecycle; role?: FileRole; displayAlias?: string; hidden?: boolean; note?: string }
  ) => void;
  toggleHideSelectedFile: () => void;
  addRelation: (sourceId: string, targetId: string, type: RelationType, label: string) => void;
  undoMindmap: () => void;
  redoMindmap: () => void;

  commitChangeItem: (queueId: string, summary: string, source?: 'manual' | 'agent') => void;
  addTodo: (title: string, projectId?: string, fileRefId?: string) => void;
  toggleTodoDone: (todoId: string) => void;
  placeDeskItem: (deskId: string, projectId: string, mode: 'ref' | 'move') => void;
  addLibraryItem: (item: Omit<LibraryItemDTO, 'id'>) => void;
  updateKnowledgeDoc: (docId: string, content: string) => void;
  snapshotKnowledgeDoc: (docId: string, name: string) => void;
  restoreKnowledgeDoc: (docId: string, snapId: string) => void;
  addQuickNote: (content: string, color: QuickNoteDTO['color']) => void;
  convertQuickNoteToTodo: (noteId: string) => void;

  addContact: (c: Omit<ContactDTO, 'id'>) => void;
  runLanScan: (cidr: string, ports: number[]) => Promise<void>;
  bindLanHostToContact: (host: LanHostDTO, contactId?: string) => void;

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
const initialTheme = loadTheme();
if (typeof document !== 'undefined') {
  document.documentElement.dataset.theme = initialTheme;
}

export const useSloganStore = create<SloganState>((set, get) => ({
  activeRoute: 'todos',
  navOrder: [...DEFAULT_PRIMARY_NAV_ORDER],
  hiddenNavIds: loadHiddenNav(),
  theme: initialTheme,

  projects: seed.projects,
  selectedProjectId: seed.projects[0]?.id ?? '',
  files: seed.files,
  relations: seed.relations,
  selectedFileId: seed.files[0]?.id ?? null,
  mindmapLayout: 'split-lr',
  focusFilter: 'all',
  undoStack: [],
  redoStack: [],

  changeQueue: seed.changeQueue,
  changeLogs: seed.changeLogs,
  todos: seed.todos,
  deskItems: seed.deskItems,
  libraryItems: seed.libraryItems,
  knowledgeDocs: seed.knowledgeDocs,
  quickNotes: seed.quickNotes,
  contacts: seed.contacts,
  lanHosts: [],
  lanScanning: false,
  lanError: null,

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
    const next: ProjectDTO = {
      id,
      code: input.code.trim() || `PRJ-${Date.now().toString().slice(-4)}`,
      name: input.name.trim(),
      description: input.description.trim(),
      archetype: input.archetype,
      domainPacks: input.domainPacks,
      bkEnabled: true,
      bkDir: `E:/Work/${input.name.trim().replace(/\s+/g, '_')}_bk`,
      bkLargeFileMb: 20,
      rootCount: 1,
      pendingChanges: 0,
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({ projects: [next, ...s.projects], selectedProjectId: id }));
    get().showToast(`已创建项目 ${next.code} 并初始化 ${next.name}_bk 影子备份`);
  },

  selectFile: (id) => set({ selectedFileId: id }),
  setMindmapLayout: (mode) => set({ mindmapLayout: mode }),
  setFocusFilter: (mode) => set({ focusFilter: mode }),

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

  addLibraryItem: (item) =>
    set((s) => ({ libraryItems: [{ ...item, id: `lib-${Date.now()}` }, ...s.libraryItems] })),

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

  addContact: (c) =>
    set((s) => ({ contacts: [{ ...c, id: `c-${Date.now()}` }, ...s.contacts] })),

  runLanScan: async (cidr, ports) => {
    set({ lanScanning: true, lanError: null });
    try {
      const hosts = await invokeLanScan(cidr, ports);
      set({ lanHosts: hosts, lanScanning: false });
    } catch (err) {
      set({
        lanScanning: false,
        lanError: err instanceof Error ? err.message : String(err),
      });
    }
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
        role: `LAN 主机 · 端口 ${host.openPorts.join(',') || '无'}`,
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
