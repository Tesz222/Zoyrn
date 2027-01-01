export type PrimaryNavId =
  | 'todos'
  | 'projects'
  | 'mindmap'
  | 'workbench'
  | 'knowledge'
  | 'library'
  | 'contacts'
  | 'agent';

export type AuxNavId = 'desk' | 'notes' | 'settings';
export type NavRouteId = PrimaryNavId | AuxNavId;

export type FileLifecycle = 'living' | 'record' | 'frozen';
export type FileRole =
  | 'input_spec'
  | 'reference'
  | 'design_code'
  | 'sim_exp'
  | 'test_report'
  | 'change_issue'
  | 'deliverable';
export type RelationType =
  | 'references'
  | 'produces'
  | 'verifies'
  | 'supersedes'
  | 'resolves';

export interface ProjectDTO {
  id: string;
  code: string;
  name: string;
  description: string;
  archetype: string;
  domainPacks: string[];
  rootDir?: string;
  bkEnabled: boolean;
  bkDir?: string;
  bkLargeFileMb: number;
  lastBkCommit?: string;
  rootCount: number;
  pendingChanges: number;
  updatedAt: string;
}

export interface FileNodeDTO {
  id: string;
  projectId: string;
  rootId: string;
  relPath: string;
  displayAlias?: string;
  isDir: boolean;
  lifecycle: FileLifecycle;
  role: FileRole;
  size: number;
  frozenTampered: boolean;
  hidden: boolean;
  versionLabel?: string;
  note?: string;
  updatedAt: string;
}

export interface FileRelationDTO {
  id: string;
  projectId: string;
  sourceRefId: string;
  targetRefId: string;
  relationType: RelationType;
  label: string;
}

export interface RelationProposalDTO {
  id: string;
  sourceRefId: string;
  sourceRelPath: string;
  targetRefId: string;
  targetRelPath: string;
  relationType: RelationType;
  label: string;
  evidence: string;
  origin: 'wikilink' | 'ai_inferred' | 'mcp';
}

export interface ChangeQueueDTO {
  id: string;
  projectId: string;
  fileRefId: string;
  relPath: string;
  diffPreview: string;
  sizeBytes: number;
  isLargeBinary: boolean;
  status: 'pending' | 'committed' | 'dismissed';
  detectedAt: string;
}

export interface ChangeLogDTO {
  id: string;
  projectId: string;
  fileRefId: string;
  relPath: string;
  summary: string;
  bkCommitHash?: string;
  source: 'manual' | 'agent' | 'mcp';
  createdAt: string;
}

export interface TodoDTO {
  id: string;
  projectId?: string;
  parentId?: string;
  fileRefId?: string;
  fileRelPath?: string;
  title: string;
  note: string;
  done: boolean;
  priority: 1 | 2 | 3 | 4;
  important: boolean;
  tags: string[];
  dueDate?: string;
  remindSnooze?: string;
}

export interface DeskItemDTO {
  id: string;
  absPath: string;
  name: string;
  size: number;
  source: 'drop' | 'paste' | 'folder' | 'menu';
  status: 'new' | 'placed' | 'archived';
  placedTo?: string;
  placedMode?: 'ref' | 'move';
  projectId?: string;
  receivedAt: string;
}

export interface LibraryItemDTO {
  id: string;
  category:
    | 'component_datasheet'
    | 'standard_spec'
    | 'research_paper'
    | 'internal_guideline'
    | 'tool_api_doc';
  code: string;
  title: string;
  vendorOrSource: string;
  status: 'active' | 'recommended' | 'nrnd' | 'eol' | 'superseded';
  tags: string[];
  filePath?: string;
  note: string;
}

export interface KnowledgeDocDTO {
  id: string;
  parentId?: string;
  projectId?: string;
  title: string;
  filePath?: string;
  content: string;
  snapshots: { id: string; name: string; content: string; createdAt: string }[];
  updatedAt: string;
}

export interface QuickNoteDTO {
  id: string;
  content: string;
  color: 'yellow' | 'orange' | 'pink' | 'purple' | 'blue' | 'green' | 'gray';
  pinned: boolean;
  projectId?: string;
  updatedAt: string;
}

export interface ContactDTO {
  id: string;
  orgName: string;
  orgKind: 'internal' | 'vendor_fae' | 'pcb_fab' | 'test_lab' | 'academic' | 'other';
  name: string;
  role: string;
  phone: string;
  email: string;
  lanIp?: string;
  lanMac?: string;
  lanHostname?: string;
  lanVendor?: string;
}

export interface LanHostDTO {
  ip: string;
  hostname?: string;
  mac?: string;
  vendor?: string;
  openPorts: number[];
  rttMs?: number;
}

export interface LocalNicDTO {
  name: string;
  ip: string;
  mask: string;
  cidr: string;
  mac?: string;
  gateway?: string;
}

export interface HostDiagDTO {
  ip: string;
  reachable: boolean;
  pingMs?: number;
  openPorts: number[];
  mac?: string;
  vendor?: string;
  rawSummary: string;
}

export interface LanMessageDTO {
  id: string;
  direction: 'incoming' | 'outgoing';
  peerIp: string;
  peerName: string;
  kind: 'text' | 'file';
  body: string;
  fileName?: string;
  fileSize?: number;
  filePath?: string;
  sha256?: string;
  sha256Verified: boolean;
  protocol: 'zoyrn_tcp' | 'ipmsg_udp';
  sentAt: string;
  placedTarget?: string;
}

export interface LanMessengerStatusDTO {
  listening: boolean;
  port: number;
  localName: string;
  inboxDir: string;
  messageCount: number;
}

export interface McpAuditDTO {
  id: string;
  actor: 'mcp' | 'agent';
  toolName: string;
  targetTable: string;
  targetId: string;
  summary: string;
  status: 'applied' | 'undone';
  createdAt: string;
}

export interface SearchHitDTO {
  entityType: string;
  entityId: string;
  title: string;
  snippet: string;
  route: NavRouteId;
}
