import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitCommitHorizontal,
  HardDrive,
  Link2,
  Lock,
  Maximize2,
  Pencil,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useZoyrnStore, type FocusFilterMode } from '../../stores/useZoyrnStore';
import {
  buildMindmapGraph,
  RELATION_LABELS,
  ROLE_LABELS,
  type FileLeafNodeData,
  type FolderBranchNodeData,
  type ProjectRootNodeData,
} from './layout';
import { LifecycleBadge, RaisedButton, RecessedInput, SoftCard } from '../../components/Neumorphic';
import { isTauriRuntime } from '../../lib/ipc';
import { isInsideStandardSkeleton, isStandardRootDir } from '../../lib/standardDirs';
import type { FileLifecycle, FileRole, RelationType } from '../../types/zoyrn';

const FILE_TEMPLATES: Record<string, { label: string; ext: string; body: string }> = {
  blank: { label: '空白文件', ext: '', body: '' },
  markdown: {
    label: 'Markdown 规格/实验笔记',
    ext: '.md',
    body: '# 工程记录\n\n## 目标指标\n- \n\n## 验证结论\n- \n',
  },
  verilog: {
    label: 'Verilog RTL 模块',
    ext: '.v',
    body: 'module top_unit (\n  input  wire clk,\n  input  wire rst_n\n);\n\nendmodule\n',
  },
  spice: {
    label: 'SPICE 仿真网表',
    ext: '.cir',
    body: '* Zoyrn SPICE Simulation\n.tran 1u 10m\n.end\n',
  },
};

/* ---------- Custom Neumorphic Mindmap Nodes ---------- */

const ProjectRootNode: React.FC<NodeProps> = ({ data }) => {
  const d = data as ProjectRootNodeData;
  return (
    <div
      className={`mindmap-flow-node${d.isDropTarget ? ' drop-target' : ''}`}
      style={{
        width: 224,
        textAlign: 'center',
        padding: '16px 18px',
      }}
      data-testid="mindmap-root-node"
    >
      <Handle id="left-out" type="source" position={Position.Left} className="mindmap-flow-handle" />
      <Handle id="right-out" type="source" position={Position.Right} className="mindmap-flow-handle" />
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <GitBranch size={16} style={{ color: 'var(--color-blurple-text)' }} aria-hidden="true" />
        <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--color-blurple-text)', fontWeight: 600 }}>
          {d.project.code}
        </span>
      </div>
      <div style={{ fontWeight: 600, fontSize: 15, wordBreak: 'break-word' }}>{d.project.name}</div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
        {d.dirCount} 目录 · {d.fileCount} 文件 · 7 层规范骨架
      </div>
    </div>
  );
};

const FolderBranchNode: React.FC<NodeProps> = ({ data }) => {
  const d = data as FolderBranchNodeData;
  const toggleCollapseNode = useZoyrnStore((s) => s.toggleCollapseNode);

  return (
    <div
      className={`mindmap-flow-node${d.selected ? ' selected' : ''}${d.isDropTarget ? ' drop-target' : ''}`}
      style={{
        width: 236,
        padding: '11px 14px',
        borderColor: d.isLegacyBucket ? 'var(--color-coral)' : undefined,
        borderStyle: d.isLegacyBucket ? 'dashed' : undefined,
      }}
      data-testid={
        d.isLegacyBucket
          ? 'mindmap-legacy-bucket'
          : d.fileNode
          ? `mindmap-dir-${d.fileNode.id}`
          : `mindmap-branch-${d.branchKey}`
      }
      data-std-dir={d.isStandardRoot ? d.relPath : undefined}
    >
      <Handle id="left-in" type="target" position={Position.Left} className="mindmap-flow-handle" />
      <Handle id="right-in" type="target" position={Position.Right} className="mindmap-flow-handle" />
      <Handle id="left-out" type="source" position={Position.Left} className="mindmap-flow-handle" />
      <Handle id="right-out" type="source" position={Position.Right} className="mindmap-flow-handle" />

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {d.collapsed ? (
          <Folder
            size={16}
            style={{ color: d.isLegacyBucket ? 'var(--color-coral-text)' : 'var(--color-blurple-text)', flexShrink: 0 }}
            aria-hidden="true"
          />
        ) : (
          <FolderOpen
            size={16}
            style={{ color: d.isLegacyBucket ? 'var(--color-coral-text)' : 'var(--color-blurple-text)', flexShrink: 0 }}
            aria-hidden="true"
          />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {d.label}
          </div>
          <div
            className="font-mono-tech"
            style={{
              fontSize: 11,
              color: d.isLegacyBucket ? 'var(--color-coral-text)' : 'var(--text-secondary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {d.subLabel}
          </div>
        </div>
        {d.isStandardRoot && (
          <span role="img" title="固定规范根目录（受骨架锁定）" aria-label="规范根目录已锁定">
            <Lock size={12} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
          </span>
        )}
        {d.hasFrozenChild && !d.isStandardRoot && (
          <span role="img" title="包含定稿基线文件" aria-label="包含定稿基线">
            <Lock size={12} style={{ color: 'var(--color-mint-text)' }} aria-hidden="true" />
          </span>
        )}
        <button
          type="button"
          className="neu-btn"
          aria-label={d.collapsed ? `展开分支 ${d.label}` : `折叠分支 ${d.label}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleCollapseNode(d.branchKey);
          }}
          style={{ padding: '2px 6px', borderRadius: 4, fontSize: 11 }}
        >
          {d.collapsed ? <ChevronRight size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
          <span className="tabular-nums">{d.childCount}</span>
        </button>
      </div>
      {d.isDropTarget && (
        <div
          className="neu-pill"
          style={{ marginTop: 8, color: 'var(--color-blurple-text)', width: '100%', justifyContent: 'center' }}
        >
          松开以移入 {d.relPath}
        </div>
      )}
    </div>
  );
};

const FileLeafNode: React.FC<NodeProps> = ({ data }) => {
  const d = data as FileLeafNodeData;
  const f = d.file;
  const fileName = f.relPath.split('/').pop() || f.relPath;

  return (
    <div
      className={`mindmap-flow-node${d.selected ? ' selected' : ''}`}
      style={{
        width: 244,
        opacity: d.dimmed ? 0.32 : 1,
        padding: '11px 14px',
      }}
      data-testid={`mindmap-node-${f.id}`}
    >
      <Handle id="left-in" type="target" position={Position.Left} className="mindmap-flow-handle" />
      <Handle id="right-in" type="target" position={Position.Right} className="mindmap-flow-handle" />
      <Handle
        id="left-rel"
        type="source"
        position={Position.Left}
        className="mindmap-flow-handle"
        style={{ top: '76%' }}
      />
      <Handle
        id="right-rel"
        type="source"
        position={Position.Right}
        className="mindmap-flow-handle"
        style={{ top: '76%' }}
      />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <strong
          style={{
            fontWeight: 600,
            fontSize: 13,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={f.displayAlias || fileName}
        >
          {f.displayAlias || fileName}
        </strong>
        <LifecycleBadge lifecycle={f.lifecycle} tampered={f.frozenTampered} />
      </div>
      <div
        className="font-mono-tech"
        style={{
          fontSize: 11,
          color: 'var(--text-secondary)',
          marginTop: 4,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={f.relPath}
      >
        {f.relPath}
      </div>
    </div>
  );
};

const NODE_TYPES = {
  projectRoot: ProjectRootNode,
  folderBranch: FolderBranchNode,
  fileLeaf: FileLeafNode,
};

/* ---------- Inner Mindmap Workspace (has useReactFlow context) ---------- */

const MindmapWorkspaceInner: React.FC = () => {
  const {
    projects,
    selectedProjectId,
    files,
    relations,
    selectedFileId,
    mindmapLayout,
    mindmapGroupBy,
    fsSyncEnabled,
    collapsedNodeIds,
    focusFilter,
    undoStack,
    redoStack,
    aiLinkOptIn,
    relationProposals,
    discoveringRelations,
    selectProject,
    selectFile,
    setMindmapLayout,
    setMindmapGroupBy,
    setFsSyncEnabled,
    setFocusFilter,
    syncProjectShadowBk,
    toggleCollapseNode,
    fsCreateDir,
    fsCreateFile,
    fsRenameOrMove,
    fsDeleteToTrash,
    updateFileMeta,
    addRelation,
    setAiLinkOptIn,
    discoverRelations,
    acceptRelationProposals,
    dismissRelationProposal,
    undoMindmap,
    redoMindmap,
    setPreviewFileId,
    showToast,
  } = useZoyrnStore();

  const { fitView } = useReactFlow();

  const [relTarget, setRelTarget] = useState('');
  const [relType, setRelType] = useState<RelationType>('references');
  const [relLabel, setRelLabel] = useState('');
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [checkedProposalIds, setCheckedProposalIds] = useState<string[]>([]);

  useEffect(() => {
    setCheckedProposalIds(relationProposals.map((p) => p.id));
  }, [relationProposals]);

  // Filesystem control UI state
  const [createMode, setCreateMode] = useState<'dir' | 'file' | null>(null);
  const [createParentPath, setCreateParentPath] = useState('');
  const [createName, setCreateName] = useState('');
  const [createTemplate, setCreateTemplate] = useState<keyof typeof FILE_TEMPLATES>('markdown');
  const [renameBaseName, setRenameBaseName] = useState('');
  const [moveTargetDir, setMoveTargetDir] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [fsError, setFsError] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    kind: 'root' | 'folder' | 'file';
    relPath: string;
    branchKey?: string;
    fileId?: string;
    isFrozen?: boolean;
  } | null>(null);

  const project = projects.find((p) => p.id === selectedProjectId) ?? projects[0];
  const projectFiles = useMemo(
    () => files.filter((f) => f.projectId === project?.id),
    [files, project?.id]
  );
  const projectDirs = useMemo(
    () => projectFiles.filter((f) => f.isDir && !f.hidden).sort((a, b) => a.relPath.localeCompare(b.relPath)),
    [projectFiles]
  );
  const validSkeletonDirs = useMemo(
    () => projectDirs.filter((d) => isInsideStandardSkeleton(d.relPath)),
    [projectDirs]
  );
  const projectRelations = useMemo(
    () => relations.filter((r) => r.projectId === project?.id),
    [relations, project?.id]
  );

  const selectedNode = projectFiles.find((f) => f.id === selectedFileId) ?? null;
  const isSelectedStandardRoot = Boolean(selectedNode?.isDir && isStandardRootDir(selectedNode.relPath));

  const selectedNodeLinks = useMemo(() => {
    if (!selectedNode || selectedNode.isDir) return { outgoing: [], incoming: [] };
    const byId = new Map(projectFiles.map((f) => [f.id, f]));
    const outgoing = projectRelations
      .filter((r) => r.sourceRefId === selectedNode.id)
      .map((r) => ({ rel: r, peer: byId.get(r.targetRefId) }))
      .filter((x): x is { rel: typeof x.rel; peer: NonNullable<typeof x.peer> } => Boolean(x.peer));
    const incoming = projectRelations
      .filter((r) => r.targetRefId === selectedNode.id)
      .map((r) => ({ rel: r, peer: byId.get(r.sourceRefId) }))
      .filter((x): x is { rel: typeof x.rel; peer: NonNullable<typeof x.peer> } => Boolean(x.peer));
    return { outgoing, incoming };
  }, [selectedNode, projectFiles, projectRelations]);

  useEffect(() => {
    if (!selectedNode) {
      setRenameBaseName('');
      setMoveTargetDir('');
      setConfirmDelete(false);
      return;
    }
    const parts = selectedNode.relPath.split('/');
    setRenameBaseName(parts[parts.length - 1] ?? '');
    const curParent = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
    setMoveTargetDir(
      curParent && isInsideStandardSkeleton(curParent)
        ? curParent
        : validSkeletonDirs[0]?.relPath ?? '01_Spec'
    );
    setConfirmDelete(false);
    setFsError(null);
  }, [selectedNode?.id, selectedNode?.relPath, validSkeletonDirs]);

  // Focus filter computation
  const matchedIds = useMemo(() => {
    const nonDirFiles = projectFiles.filter((f) => !f.isDir);
    if (focusFilter === 'all') return new Set(nonDirFiles.map((f) => f.id));
    if (focusFilter === 'living' || focusFilter === 'frozen') {
      return new Set(nonDirFiles.filter((f) => f.lifecycle === focusFilter).map((f) => f.id));
    }
    if (focusFilter === 'recent_7d') {
      const cutoff = Date.now() - 7 * 86400 * 1000;
      return new Set(nonDirFiles.filter((f) => Date.parse(f.updatedAt) >= cutoff).map((f) => f.id));
    }
    if (focusFilter === 'chain' && selectedFileId) {
      const set = new Set<string>([selectedFileId]);
      let changed = true;
      while (changed) {
        changed = false;
        projectRelations.forEach((r) => {
          if (set.has(r.sourceRefId) && !set.has(r.targetRefId)) {
            set.add(r.targetRefId);
            changed = true;
          }
          if (set.has(r.targetRefId) && !set.has(r.sourceRefId)) {
            set.add(r.sourceRefId);
            changed = true;
          }
        });
      }
      return set;
    }
    return new Set(nonDirFiles.map((f) => f.id));
  }, [focusFilter, projectFiles, projectRelations, selectedFileId]);

  const { nodes: computedNodes, edges: computedEdges } = useMemo(() => {
    if (!project) return { nodes: [], edges: [] };
    return buildMindmapGraph({
      project,
      files: projectFiles,
      relations: projectRelations,
      layoutMode: mindmapLayout,
      groupBy: mindmapGroupBy,
      collapsedNodeIds,
      matchedIds,
      selectedFileId,
      fsSyncEnabled,
      dropTargetId,
    });
  }, [
    project,
    projectFiles,
    projectRelations,
    mindmapLayout,
    mindmapGroupBy,
    collapsedNodeIds,
    matchedIds,
    selectedFileId,
    fsSyncEnabled,
    dropTargetId,
  ]);

  // Local nodes state so dragging is silky smooth while keeping auto-layout synced
  const [flowNodes, setFlowNodes] = useState<Node[]>(computedNodes);
  useEffect(() => {
    setFlowNodes(computedNodes);
  }, [computedNodes]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        fitView({ padding: 0.16, duration: 240 });
      } catch {
        /* ignore in JSDOM */
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [project?.id, mindmapLayout, mindmapGroupBy, collapsedNodeIds.length, projectFiles.length, fitView]);

  const findOverlappingDropTarget = useCallback(
    (dragged: Node): Node | null => {
      if (!fsSyncEnabled || mindmapGroupBy !== 'directory') return null;
      const cx = dragged.position.x + 115;
      const cy = dragged.position.y + 38;
      for (const candidate of computedNodes) {
        if (candidate.id === dragged.id) continue;
        if (candidate.type !== 'folderBranch') continue;
        const d = candidate.data as FolderBranchNodeData;
        if (d.isRoleBranch || d.isLegacyBucket || !isInsideStandardSkeleton(d.relPath)) continue;
        const left = candidate.position.x - 12;
        const right = candidate.position.x + 240;
        const top = candidate.position.y - 12;
        const bottom = candidate.position.y + 92;
        if (cx >= left && cx <= right && cy >= top && cy <= bottom) {
          return candidate;
        }
      }
      return null;
    },
    [computedNodes, fsSyncEnabled, mindmapGroupBy]
  );

  const handleNodeDrag = useCallback(
    (_evt: unknown, dragged: Node) => {
      setFlowNodes((prev) => prev.map((n) => (n.id === dragged.id ? { ...n, position: dragged.position } : n)));
      const hit = findOverlappingDropTarget(dragged);
      setDropTargetId(hit ? hit.id : null);
    },
    [findOverlappingDropTarget]
  );

  const handleNodeDragStop = useCallback(
    async (_evt: unknown, dragged: Node) => {
      const hit = findOverlappingDropTarget(dragged);
      setDropTargetId(null);

      if (!hit) {
        // Snap cleanly back to mindmap tree coordinates
        setFlowNodes(computedNodes);
        return;
      }

      let sourceFileId: string | null = null;
      let sourceRelPath: string | null = null;
      if (dragged.type === 'fileLeaf') {
        const f = (dragged.data as FileLeafNodeData).file;
        sourceFileId = f.id;
        sourceRelPath = f.relPath;
      } else if (dragged.type === 'folderBranch') {
        const f = (dragged.data as FolderBranchNodeData).fileNode;
        if (f) {
          sourceFileId = f.id;
          sourceRelPath = f.relPath;
        }
      }
      if (!sourceFileId || !sourceRelPath) {
        setFlowNodes(computedNodes);
        return;
      }

      const baseName = sourceRelPath.split('/').pop() || sourceRelPath;
      const destDir =
        hit.type === 'projectRoot' ? '' : (hit.data as FolderBranchNodeData).relPath;
      const newRelPath = destDir ? `${destDir}/${baseName}` : baseName;

      const res = await fsRenameOrMove(sourceFileId, newRelPath, false);
      if (!res.ok) {
        setFsError(res.error ?? '移动失败');
        showToast(res.error ?? '移动失败');
        setFlowNodes(computedNodes);
      } else {
        setFsError(null);
      }
    },
    [computedNodes, findOverlappingDropTarget, fsRenameOrMove, showToast]
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target) return;
      if (!conn.source.startsWith('file:') || !conn.target.startsWith('file:')) return;
      const srcId = conn.source.slice(5);
      const tgtId = conn.target.slice(5);
      if (srcId === tgtId) return;
      addRelation(srcId, tgtId, 'references', '画布拖线关联');
      showToast('已通过画布拖线建立语义关系边');
    },
    [addRelation, showToast]
  );

  const handleNodeClick = useCallback(
    (_evt: React.MouseEvent, node: Node) => {
      if (node.type === 'fileLeaf') {
        const f = (node.data as FileLeafNodeData).file;
        selectFile(f.id);
      } else if (node.type === 'folderBranch') {
        const d = node.data as FolderBranchNodeData;
        if (d.fileNode) selectFile(d.fileNode.id);
      }
    },
    [selectFile]
  );

  const handleNodeDoubleClick = useCallback(
    (_evt: React.MouseEvent, node: Node) => {
      if (node.type === 'fileLeaf') {
        const f = (node.data as FileLeafNodeData).file;
        setPreviewFileId(f.id);
      }
    },
    [setPreviewFileId]
  );

  const handleNodeContextMenu = useCallback(
    (evt: React.MouseEvent, node: Node) => {
      evt.preventDefault();
      const x = Math.min(evt.clientX, window.innerWidth - 230);
      const y = Math.min(evt.clientY, window.innerHeight - 280);
      if (node.type === 'projectRoot') {
        setContextMenu({ x, y, kind: 'root', relPath: '' });
      } else if (node.type === 'folderBranch') {
        const d = node.data as FolderBranchNodeData;
        if (d.fileNode) selectFile(d.fileNode.id);
        setContextMenu({
          x,
          y,
          kind: 'folder',
          relPath: d.isRoleBranch ? '' : d.relPath,
          branchKey: d.branchKey,
          fileId: d.fileNode?.id,
          isFrozen: d.hasFrozenChild,
        });
      } else if (node.type === 'fileLeaf') {
        const f = (node.data as FileLeafNodeData).file;
        selectFile(f.id);
        setContextMenu({
          x,
          y,
          kind: 'file',
          relPath: f.relPath,
          fileId: f.id,
          isFrozen: f.lifecycle === 'frozen',
        });
      }
    },
    [selectFile]
  );

  const openCreateBarAt = (mode: 'dir' | 'file', parentRel: string) => {
    setFsError(null);
    const safeParent =
      parentRel && isInsideStandardSkeleton(parentRel)
        ? parentRel
        : validSkeletonDirs.find((d) => d.relPath === '03_Design')?.relPath ??
          validSkeletonDirs[0]?.relPath ??
          '01_Spec';
    setCreateParentPath(safeParent);
    setCreateName('');
    setCreateMode(mode);
  };

  const openCreateBar = (mode: 'dir' | 'file') => {
    const candidate = selectedNode
      ? selectedNode.isDir
        ? selectedNode.relPath
        : selectedNode.relPath.includes('/')
        ? selectedNode.relPath.slice(0, selectedNode.relPath.lastIndexOf('/'))
        : ''
      : '';
    openCreateBarAt(mode, candidate);
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createMode) return;
    setFsError(null);
    if (createMode === 'dir') {
      const res = await fsCreateDir(createParentPath, createName);
      if (!res.ok) {
        setFsError(res.error ?? '新建文件夹失败');
      } else {
        setCreateMode(null);
        setCreateName('');
      }
    } else {
      const tpl = FILE_TEMPLATES[createTemplate];
      const finalName =
        createName.trim() && !createName.includes('.') && tpl.ext
          ? `${createName.trim()}${tpl.ext}`
          : createName.trim();
      const res = await fsCreateFile(createParentPath, finalName, tpl.body);
      if (!res.ok) {
        setFsError(res.error ?? '新建文件失败');
      } else {
        setCreateMode(null);
        setCreateName('');
      }
    }
  };

  const handleRenameSubmit = async () => {
    if (!selectedNode) return;
    setFsError(null);
    const cleanBase = renameBaseName.trim().replace(/^\/+|\/+$/g, '');
    if (!cleanBase) {
      setFsError('物理名称不能为空');
      return;
    }
    const parent = selectedNode.relPath.includes('/')
      ? selectedNode.relPath.slice(0, selectedNode.relPath.lastIndexOf('/'))
      : '';
    const newRel = parent ? `${parent}/${cleanBase}` : cleanBase;
    const res = await fsRenameOrMove(selectedNode.id, newRel, false);
    if (!res.ok) setFsError(res.error ?? '物理重命名失败');
  };

  const handleMoveSubmit = async () => {
    if (!selectedNode) return;
    setFsError(null);
    const baseName = selectedNode.relPath.split('/').pop() || selectedNode.relPath;
    const newRel = moveTargetDir ? `${moveTargetDir}/${baseName}` : baseName;
    const res = await fsRenameOrMove(selectedNode.id, newRel, false);
    if (!res.ok) setFsError(res.error ?? '移动失败');
  };

  const handleDeleteConfirm = async () => {
    if (!selectedNode) return;
    setFsError(null);
    const res = await fsDeleteToTrash(selectedNode.id, false);
    if (!res.ok) {
      setFsError(res.error ?? '删除失败');
      setConfirmDelete(false);
    } else {
      setConfirmDelete(false);
    }
  };

  if (!project) {
    return (
      <SoftCard>
        <h2>尚未选择项目</h2>
        <p style={{ color: 'var(--text-secondary)' }}>请先在「项目」页新建项目并挂载本地目录。</p>
      </SoftCard>
    );
  }

  const runtimeLabel = isTauriRuntime() ? '桌面直连本地磁盘' : '浏览器沙箱预览（桌面端自动直连硬盘）';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: '100%' }}>
      {/* Mindmap Toolbar Row 1: Project, Topology, Grouping, FS Control */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <select
          aria-label="选择导图项目"
          className="neu-select"
          style={{ width: 228 }}
          value={project.id}
          onChange={(e) => selectProject(e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </select>

        <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="思维导图拓扑">
          <RaisedButton
            active={mindmapLayout === 'split-lr'}
            onClick={() => setMindmapLayout('split-lr')}
            data-testid="layout-split-lr"
          >
            左右导图
          </RaisedButton>
          <RaisedButton
            active={mindmapLayout === 'right-tree'}
            onClick={() => setMindmapLayout('right-tree')}
            data-testid="layout-right-tree"
          >
            右侧树状
          </RaisedButton>
        </div>

        <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="分支维度">
          <RaisedButton
            active={mindmapGroupBy === 'directory'}
            onClick={() => setMindmapGroupBy('directory')}
            data-testid="group-by-directory"
          >
            按目录树
          </RaisedButton>
          <RaisedButton
            active={mindmapGroupBy === 'role'}
            onClick={() => setMindmapGroupBy('role')}
            data-testid="group-by-role"
          >
            按工程角色
          </RaisedButton>
        </div>

        <RaisedButton
          active={fsSyncEnabled}
          onClick={() => setFsSyncEnabled(!fsSyncEnabled)}
          data-testid="fs-sync-toggle"
          title="控制是否允许在导图上直接新建、移动、重命名和移入回收站"
        >
          <HardDrive size={15} aria-hidden="true" />
          <span>{fsSyncEnabled ? '物理控制：开' : '只读保护：开'}</span>
        </RaisedButton>

        {fsSyncEnabled && (
          <div style={{ display: 'flex', gap: 8 }}>
            <RaisedButton
              variant="primary"
              onClick={() => openCreateBar('dir')}
              data-testid="btn-new-folder"
            >
              <FolderPlus size={15} aria-hidden="true" />
              <span>新建文件夹</span>
            </RaisedButton>
            <RaisedButton
              variant="primary"
              onClick={() => openCreateBar('file')}
              data-testid="btn-new-file"
            >
              <FilePlus2 size={15} aria-hidden="true" />
              <span>新建文件</span>
            </RaisedButton>
          </div>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <RaisedButton
            active={discoverOpen}
            onClick={() => setDiscoverOpen((v) => !v)}
            data-testid="btn-discover-relations"
            title="离线扫描 Obsidian [[双链]]，或按需启用 AI 阅读串联文档关系"
          >
            <Link2 size={15} aria-hidden="true" />
            <span>
              发现关联{relationProposals.length > 0 ? ` (${relationProposals.length})` : ''}
            </span>
          </RaisedButton>
          <RaisedButton
            onClick={() => syncProjectShadowBk(project.id, '导图触发 _bk 影子同步')}
            data-testid="mindmap-sync-bk"
            title="立即将当前工程同步并提交至 _bk 影子 Git 仓库"
          >
            <GitCommitHorizontal size={15} aria-hidden="true" />
            <span>同步 _bk</span>
          </RaisedButton>
          <RaisedButton
            aria-label="居中适配思维导图"
            onClick={() => fitView({ padding: 0.16, duration: 240 })}
            data-testid="mindmap-fit-view"
          >
            <Maximize2 size={15} aria-hidden="true" />
          </RaisedButton>
          <RaisedButton
            aria-label="撤销画布操作"
            disabled={undoStack.length === 0}
            onClick={undoMindmap}
            data-testid="mindmap-undo"
          >
            <RotateCcw size={15} aria-hidden="true" />
          </RaisedButton>
          <RaisedButton
            aria-label="重做画布操作"
            disabled={redoStack.length === 0}
            onClick={redoMindmap}
            data-testid="mindmap-redo"
          >
            <RotateCw size={15} aria-hidden="true" />
          </RaisedButton>
        </div>
      </div>

      {/* Toolbar Row 2: Focus Filter Pills */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} role="group" aria-label="专注过滤器">
        {(
          [
            ['all', '全部'],
            ['living', '仅活文件'],
            ['frozen', '仅定稿'],
            ['recent_7d', '近7天变更'],
            ['chain', '上下游关系链'],
          ] as [FocusFilterMode, string][]
        ).map(([m, label]) => (
          <RaisedButton
            key={m}
            active={focusFilter === m}
            onClick={() => setFocusFilter(m)}
            data-testid={`focus-filter-${m}`}
            style={{ padding: '7px 14px', fontSize: 13 }}
          >
            {label}
          </RaisedButton>
        ))}
        <span className="neu-pill" style={{ marginLeft: 'auto', color: 'var(--text-secondary)' }}>
          {runtimeLabel}
        </span>
      </div>

      {/* Inline Create Folder / File Bar */}
      {/* Opt-in Obsidian [[Wikilink]] & AI Relation Discovery Panel */}
      {discoverOpen && (
        <SoftCard style={{ padding: 16 }} data-testid="relation-discovery-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Link2 size={15} style={{ color: 'var(--color-blurple-text)' }} aria-hidden="true" />
                <span>文档关联发现（Obsidian [[双链]] + 可选 AI 串联）</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                默认仅解析文档内显式 [[双链]]；AI 阅读串联默认关闭，仅在勾选同意后按需触发，所有连线须您勾选确认才会写入导图。
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <RaisedButton
                variant="primary"
                disabled={discoveringRelations}
                onClick={() => discoverRelations(false)}
                data-testid="btn-scan-wikilinks"
              >
                <Link2 size={14} aria-hidden="true" />
                <span>扫描 [[双链]]（纯离线）</span>
              </RaisedButton>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '4px 8px',
                  borderRadius: 4,
                  background: 'var(--surface-hover)',
                }}
              >
                <input
                  type="checkbox"
                  data-testid="ai-link-optin-checkbox"
                  checked={aiLinkOptIn}
                  onChange={(e) => setAiLinkOptIn(e.target.checked)}
                />
                <span>启用 AI 语义阅读串联（可选）</span>
              </label>
              <RaisedButton
                disabled={!aiLinkOptIn || discoveringRelations}
                onClick={() => discoverRelations(true)}
                data-testid="btn-scan-ai-relations"
              >
                <Sparkles size={14} aria-hidden="true" />
                <span>AI 阅读扫描关联</span>
              </RaisedButton>
            </div>
          </div>

          {relationProposals.length > 0 && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {relationProposals.map((p) => {
                const checked = checkedProposalIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    data-testid={`relation-proposal-${p.id}`}
                    className="notion-block-row"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      border: '1px solid var(--border-hairline)',
                      padding: '8px 10px',
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`选择关联提案 ${p.sourceRelPath} 到 ${p.targetRelPath}`}
                      checked={checked}
                      onChange={(e) =>
                        setCheckedProposalIds((prev) =>
                          e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                        )
                      }
                    />
                    <span
                      className="neu-pill"
                      style={{
                        color: p.origin === 'wikilink' ? 'var(--color-blurple-text)' : 'var(--color-mint-text)',
                        flexShrink: 0,
                      }}
                    >
                      {p.origin === 'wikilink' ? '[[双链]]' : 'AI 建议'}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="font-mono-tech" style={{ fontSize: 12, fontWeight: 500 }}>
                        {p.sourceRelPath} → [{RELATION_LABELS[p.relationType]}] {p.label} → {p.targetRelPath}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {p.evidence}
                      </div>
                    </div>
                    <RaisedButton
                      style={{ padding: '4px 8px', fontSize: 12 }}
                      onClick={() => dismissRelationProposal(p.id)}
                    >
                      忽略
                    </RaisedButton>
                  </div>
                );
              })}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <RaisedButton
                  variant="primary"
                  disabled={checkedProposalIds.length === 0}
                  data-testid="btn-accept-proposals"
                  onClick={() => acceptRelationProposals(checkedProposalIds)}
                >
                  采纳选中连线 ({checkedProposalIds.length})
                </RaisedButton>
                <RaisedButton onClick={() => setDiscoverOpen(false)}>收起</RaisedButton>
              </div>
            </div>
          )}
        </SoftCard>
      )}

      {createMode && (
        <SoftCard style={{ padding: 18 }} data-testid="fs-create-bar">
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
            规范骨架模式：顶级目录固定为 01_Spec ~ 07_Deliverable，请在标准目录内新建子目录或文件。
          </div>
          <form onSubmit={handleSubmitCreate} className="responsive-form-grid">
            <select
              aria-label="选择父目录"
              data-testid="fs-create-parent-select"
              className="neu-select"
              value={createParentPath}
              onChange={(e) => setCreateParentPath(e.target.value)}
            >
              {validSkeletonDirs.map((d) => (
                <option key={d.id} value={d.relPath}>
                  {d.displayAlias ? `${d.relPath}/ (${d.displayAlias})` : `${d.relPath}/`}
                </option>
              ))}
            </select>
            <RecessedInput
              data-testid="fs-create-name-input"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder={createMode === 'dir' ? '输入子目录名，如 fpga_rtl' : '输入文件名，如 top_adc.v'}
              autoFocus
            />
            {createMode === 'file' && (
              <select
                aria-label="文件模板"
                className="neu-select"
                value={createTemplate}
                onChange={(e) => setCreateTemplate(e.target.value as keyof typeof FILE_TEMPLATES)}
              >
                {Object.entries(FILE_TEMPLATES).map(([k, v]) => (
                  <option key={k} value={k}>
                    模板：{v.label}
                  </option>
                ))}
              </select>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <RaisedButton type="submit" variant="primary" data-testid="fs-create-submit-btn">
                {createMode === 'dir' ? '确认新建文件夹' : '确认新建文件'}
              </RaisedButton>
              <RaisedButton type="button" onClick={() => setCreateMode(null)}>
                取消
              </RaisedButton>
            </div>
          </form>
        </SoftCard>
      )}

      {fsError && (
        <div
          role="alert"
          data-testid="fs-error-banner"
          className="neu-card"
          style={{
            padding: '12px 18px',
            color: 'var(--color-coral-text)',
            fontWeight: 500,
          }}
        >
          {fsError}
        </div>
      )}

      {/* Main Split: Real Interactive @xyflow/react Mindmap Canvas + Inspector */}
      <div className="mindmap-workspace-grid">
        <SoftCard
          className="mindmap-canvas-card"
          style={{ padding: 18 }}
          aria-label="工程导图画布"
          data-testid="mindmap-canvas"
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                影子备份：{project.bkDir} · 提示：拖拽文件/文件夹节点到目标目录可直接移动，拖拽底部锚点可连语义关系边，双击文件快览
              </span>
            </div>
            <span className="neu-pill tabular-nums">
              {projectDirs.length} 目录 · {projectFiles.filter((f) => !f.hidden && !f.isDir).length} 文件 · {projectRelations.length} 关系边
            </span>
          </div>

          <div className="mindmap-flow-stage">
            <ReactFlow
              nodes={flowNodes}
              edges={computedEdges}
              nodeTypes={NODE_TYPES}
              connectionMode={ConnectionMode.Loose}
              onNodeClick={(e, n) => {
                setContextMenu(null);
                handleNodeClick(e, n);
              }}
              onNodeDoubleClick={handleNodeDoubleClick}
              onNodeContextMenu={handleNodeContextMenu}
              onPaneClick={() => setContextMenu(null)}
              onNodeDrag={handleNodeDrag}
              onNodeDragStop={handleNodeDragStop}
              onConnect={handleConnect}
              fitView
              fitViewOptions={{ padding: 0.16 }}
              minZoom={0.3}
              maxZoom={1.8}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.1} color="#d6d4cf" />
              <Controls showInteractive={false} />
              <MiniMap
                ariaLabel="导图缩略导航"
                pannable
                zoomable
                nodeColor={(n) =>
                  n.type === 'projectRoot'
                    ? '#2eaadc'
                    : n.type === 'folderBranch'
                    ? '#9b9993'
                    : '#d6d4cf'
                }
              />
            </ReactFlow>
          </div>
        </SoftCard>

        {/* Right Node Inspector (Supports BOTH Folders & Files + Direct FS Ops) */}
        <aside aria-label="节点属性与文件控制面板">
          <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>节点检查器</h3>
              {selectedNode && (
                <span className="neu-pill" style={{ color: 'var(--color-blurple-text)' }}>
                  {selectedNode.isDir ? '文件夹' : '文件'}
                </span>
              )}
            </div>

            {!selectedNode ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                点击左侧思维导图中的任意文件夹或文件节点，查看属性并执行文件操作。
              </p>
            ) : (
              <>
                <div>
                  <div style={{ fontWeight: 600 }}>{selectedNode.displayAlias || selectedNode.relPath}</div>
                  <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                    {selectedNode.relPath}
                  </div>
                </div>

                {!selectedNode.isDir && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <RaisedButton
                      variant="primary"
                      onClick={() => setPreviewFileId(selectedNode.id)}
                      data-testid="btn-open-preview"
                    >
                      <Eye size={15} aria-hidden="true" />
                      <span>空格快览</span>
                    </RaisedButton>
                    <RaisedButton
                      onClick={() => updateFileMeta(selectedNode.id, { hidden: true })}
                      data-testid="btn-hide-node"
                    >
                      <EyeOff size={15} aria-hidden="true" />
                      <span>仅导图隐藏</span>
                    </RaisedButton>
                  </div>
                )}

                {/* Direct Filesystem Operations Section */}
                <div
                  className="notion-callout"
                  style={{
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-blurple-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <HardDrive size={13} aria-hidden="true" />
                    <span>文件系统操作{fsSyncEnabled ? '' : '（只读锁定中）'}</span>
                  </div>

                  {isSelectedStandardRoot ? (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }} data-testid="standard-root-lock-notice">
                      🔒 固定规范根目录（{selectedNode.relPath}）：为保证全项目目录结构整齐一致，禁止改名、移动或删除；您可在其内部自由新建子目录与文件。
                    </div>
                  ) : (
                    <>
                      {/* Physical Rename */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          物理重命名（直接修改磁盘名称）
                          <RecessedInput
                            style={{ marginTop: 4 }}
                            disabled={!fsSyncEnabled}
                            data-testid="fs-rename-input"
                            value={renameBaseName}
                            onChange={(e) => setRenameBaseName(e.target.value)}
                          />
                        </label>
                        <RaisedButton
                          disabled={!fsSyncEnabled}
                          onClick={handleRenameSubmit}
                          data-testid="fs-rename-submit-btn"
                          style={{ padding: '8px 12px', fontSize: 13 }}
                        >
                          <Pencil size={14} aria-hidden="true" />
                          <span>应用物理改名</span>
                        </RaisedButton>
                      </div>

                      {/* Physical Move */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          归位 / 移动至标准目录（也可画布拖拽）
                          <select
                            className="neu-select"
                            style={{ marginTop: 4 }}
                            disabled={!fsSyncEnabled}
                            data-testid="fs-move-target-select"
                            value={moveTargetDir}
                            onChange={(e) => setMoveTargetDir(e.target.value)}
                          >
                            {validSkeletonDirs
                              .filter(
                                (d) =>
                                  d.id !== selectedNode.id &&
                                  !d.relPath.startsWith(`${selectedNode.relPath}/`)
                              )
                              .map((d) => (
                                <option key={d.id} value={d.relPath}>
                                  {d.displayAlias ? `${d.relPath}/ (${d.displayAlias})` : `${d.relPath}/`}
                                </option>
                              ))}
                          </select>
                        </label>
                        <RaisedButton
                          disabled={!fsSyncEnabled}
                          onClick={handleMoveSubmit}
                          data-testid="fs-move-submit-btn"
                          style={{ padding: '8px 12px', fontSize: 13 }}
                        >
                          <FolderInput size={14} aria-hidden="true" />
                          <span>执行目录归位 / 移动</span>
                        </RaisedButton>
                      </div>

                      {/* Safe Delete to Trash */}
                      {!confirmDelete ? (
                        <RaisedButton
                          variant="danger"
                          disabled={!fsSyncEnabled}
                          onClick={() => setConfirmDelete(true)}
                          data-testid="fs-delete-btn"
                          style={{ padding: '8px 12px', fontSize: 13 }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>移入系统回收站</span>
                        </RaisedButton>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ fontSize: 12, color: 'var(--color-coral-text)', fontWeight: 500 }}>
                            确认将「{selectedNode.relPath}」移入系统回收站？
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <RaisedButton
                              variant="danger"
                              onClick={handleDeleteConfirm}
                              data-testid="fs-delete-confirm-btn"
                              style={{ flex: 1, padding: '8px 10px', fontSize: 13 }}
                            >
                              确认移入回收站
                            </RaisedButton>
                            <RaisedButton
                              onClick={() => setConfirmDelete(false)}
                              style={{ padding: '8px 10px', fontSize: 13 }}
                            >
                              取消
                            </RaisedButton>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Alias & Metadata */}
                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  画布显示别名（仅改画布显示，不动磁盘名）
                  <RecessedInput
                    style={{ marginTop: 6 }}
                    value={selectedNode.displayAlias ?? ''}
                    onChange={(e) => updateFileMeta(selectedNode.id, { displayAlias: e.target.value })}
                    placeholder="输入显示别名..."
                  />
                </label>

                {!selectedNode.isDir && (
                  <>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      文件活性
                      <select
                        className="neu-select"
                        style={{ marginTop: 6 }}
                        value={selectedNode.lifecycle}
                        onChange={(e) =>
                          updateFileMeta(selectedNode.id, { lifecycle: e.target.value as FileLifecycle })
                        }
                      >
                        <option value="living">活文件（持续更新 · 进入变更队列）</option>
                        <option value="record">静态记录（一次性档案）</option>
                        <option value="frozen">定稿基线（防移动/删除锁定）</option>
                      </select>
                    </label>

                    <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      工程角色
                      <select
                        className="neu-select"
                        style={{ marginTop: 6 }}
                        value={selectedNode.role}
                        onChange={(e) => updateFileMeta(selectedNode.id, { role: e.target.value as FileRole })}
                      >
                        {Object.entries(ROLE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div style={{ paddingTop: 4 }}>
                      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>
                        新增语义关系边
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <select
                          aria-label="关系类型"
                          className="neu-select"
                          value={relType}
                          onChange={(e) => setRelType(e.target.value as RelationType)}
                        >
                          {Object.entries(RELATION_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="目标文件"
                          className="neu-select"
                          value={relTarget}
                          onChange={(e) => setRelTarget(e.target.value)}
                        >
                          <option value="">选择目标文件...</option>
                          {projectFiles
                            .filter((f) => !f.isDir && f.id !== selectedNode.id)
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.displayAlias || f.relPath}
                              </option>
                            ))}
                        </select>
                        <RecessedInput
                          value={relLabel}
                          onChange={(e) => setRelLabel(e.target.value)}
                          placeholder="关系说明（如：依据此仿真结果）"
                        />
                        <RaisedButton
                          variant="primary"
                          disabled={!relTarget}
                          onClick={() => {
                            if (!relTarget) return;
                            addRelation(selectedNode.id, relTarget, relType, relLabel);
                            setRelLabel('');
                          }}
                        >
                          添加关系连线
                        </RaisedButton>
                      </div>
                    </div>

                    {/* Bidirectional Backlinks (Obsidian-style) */}
                    <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }} data-testid="inspector-backlinks">
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                        双向关联 / Backlinks ({selectedNodeLinks.outgoing.length + selectedNodeLinks.incoming.length})
                      </div>
                      {selectedNodeLinks.outgoing.length === 0 && selectedNodeLinks.incoming.length === 0 ? (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          暂无双向关联。可在上方手动连线或点击「发现关联」扫描 [[双链]]。
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {selectedNodeLinks.outgoing.map(({ rel, peer }) => (
                            <button
                              key={`out-${rel.id}`}
                              type="button"
                              className="notion-block-row"
                              style={{ textAlign: 'left', fontSize: 12, cursor: 'pointer', border: 'none', background: 'transparent' }}
                              onClick={() => selectFile(peer.id)}
                            >
                              <span style={{ color: 'var(--color-blurple-text)', fontWeight: 500 }}>
                                → [{RELATION_LABELS[rel.relationType]}]
                              </span>{' '}
                              <span>{peer.displayAlias || peer.relPath}</span>
                            </button>
                          ))}
                          {selectedNodeLinks.incoming.map(({ rel, peer }) => (
                            <button
                              key={`in-${rel.id}`}
                              type="button"
                              className="notion-block-row"
                              style={{ textAlign: 'left', fontSize: 12, cursor: 'pointer', border: 'none', background: 'transparent' }}
                              onClick={() => selectFile(peer.id)}
                            >
                              <span style={{ color: 'var(--color-mint-text)', fontWeight: 500 }}>
                                ← 被引用 [{RELATION_LABELS[rel.relationType]}]
                              </span>{' '}
                              <span>{peer.displayAlias || peer.relPath}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </SoftCard>
        </aside>
      </div>

      {/* Right-Click Context Menu for Mindmap Nodes */}
      {contextMenu && (
        <div
          role="menu"
          aria-label="导图节点快捷菜单"
          data-testid="mindmap-context-menu"
          className="notion-popover"
          style={{
            position: 'fixed',
            left: contextMenu.x,
            top: contextMenu.y,
            zIndex: 60,
            padding: 6,
            width: 210,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <div
            className="font-mono-tech"
            style={{
              fontSize: 11,
              color: 'var(--text-secondary)',
              padding: '2px 6px 6px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {contextMenu.relPath || project.name}
          </div>

          {contextMenu.kind === 'folder' &&
            isInsideStandardSkeleton(contextMenu.relPath) &&
            fsSyncEnabled && (
              <>
                <RaisedButton
                  role="menuitem"
                  data-testid="ctx-new-folder"
                  style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
                  onClick={() => {
                    const p = contextMenu.relPath;
                    setContextMenu(null);
                    openCreateBarAt('dir', p);
                  }}
                >
                  <FolderPlus size={14} aria-hidden="true" />
                  <span>在此新建子目录</span>
                </RaisedButton>
                <RaisedButton
                  role="menuitem"
                  data-testid="ctx-new-file"
                  style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
                  onClick={() => {
                    const p = contextMenu.relPath;
                    setContextMenu(null);
                    openCreateBarAt('file', p);
                  }}
                >
                  <FilePlus2 size={14} aria-hidden="true" />
                  <span>在此新建文件</span>
                </RaisedButton>
              </>
            )}

          {contextMenu.kind === 'folder' && contextMenu.branchKey && (
            <RaisedButton
              role="menuitem"
              style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
              onClick={() => {
                toggleCollapseNode(contextMenu.branchKey!);
                setContextMenu(null);
              }}
            >
              <ChevronRight size={14} aria-hidden="true" />
              <span>折叠 / 展开分支</span>
            </RaisedButton>
          )}

          {contextMenu.kind === 'file' && contextMenu.fileId && (
            <>
              <RaisedButton
                role="menuitem"
                data-testid="ctx-quick-preview"
                style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
                onClick={() => {
                  setPreviewFileId(contextMenu.fileId!);
                  setContextMenu(null);
                }}
              >
                <Eye size={14} aria-hidden="true" />
                <span>空格快览文件</span>
              </RaisedButton>
              <RaisedButton
                role="menuitem"
                data-testid="ctx-toggle-frozen"
                style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
                onClick={() => {
                  updateFileMeta(contextMenu.fileId!, {
                    lifecycle: contextMenu.isFrozen ? 'living' : 'frozen',
                  });
                  showToast(contextMenu.isFrozen ? '已解除定稿基线锁（转为活文件）' : '已锁定为定稿基线（防移动/删除）');
                  setContextMenu(null);
                }}
              >
                {contextMenu.isFrozen ? <Unlock size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />}
                <span>{contextMenu.isFrozen ? '解除定稿基线锁' : '设为定稿基线锁'}</span>
              </RaisedButton>
            </>
          )}

          {contextMenu.relPath && (
            <RaisedButton
              role="menuitem"
              style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
              onClick={() => {
                navigator.clipboard?.writeText(contextMenu.relPath).catch(() => {});
                showToast(`已复制相对路径：${contextMenu.relPath}`);
                setContextMenu(null);
              }}
            >
              <Copy size={14} aria-hidden="true" />
              <span>复制相对路径</span>
            </RaisedButton>
          )}

          {contextMenu.kind === 'root' && (
            <RaisedButton
              role="menuitem"
              style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
              onClick={() => {
                syncProjectShadowBk(project.id, '导图右键触发 _bk 同步');
                setContextMenu(null);
              }}
            >
              <GitCommitHorizontal size={14} aria-hidden="true" />
              <span>同步 _bk 影子备份</span>
            </RaisedButton>
          )}

          {contextMenu.fileId && fsSyncEnabled && !isStandardRootDir(contextMenu.relPath) && (
            <RaisedButton
              role="menuitem"
              variant="danger"
              data-testid="ctx-delete-trash"
              style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 13 }}
              onClick={async () => {
                const targetId = contextMenu.fileId!;
                setContextMenu(null);
                const res = await fsDeleteToTrash(targetId, false);
                if (!res.ok) setFsError(res.error ?? '删除失败');
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>移入系统回收站</span>
            </RaisedButton>
          )}
        </div>
      )}
    </div>
  );
};

export const MindmapPage: React.FC = () => (
  <ReactFlowProvider>
    <MindmapWorkspaceInner />
  </ReactFlowProvider>
);
