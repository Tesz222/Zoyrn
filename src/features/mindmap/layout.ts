import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { FileNodeDTO, FileRelationDTO, FileRole, ProjectDTO, RelationType } from '../../types/slogan';

export type MindmapLayoutMode = 'right-tree' | 'split-lr';
export type MindmapGroupBy = 'directory' | 'role';

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  side: 'center' | 'left' | 'right';
}

export const RELATION_LABELS: Record<RelationType, string> = {
  references: '依据/参考',
  produces: '产出/生成',
  verifies: '验证/测试',
  supersedes: '演进/替代',
  resolves: '整改/问题',
};

export const RELATION_COLORS: Record<RelationType, string> = {
  references: '#4334c9',
  produces: '#1d4ed8',
  verifies: '#0b5e57',
  supersedes: '#92400e',
  resolves: '#b41d2b',
};

export const ROLE_LABELS: Record<FileRole, string> = {
  input_spec: '输入/规格',
  reference: '参考/资料',
  design_code: '设计/源码',
  sim_exp: '仿真/实验',
  test_report: '测试/报告',
  change_issue: '变更/问题',
  deliverable: '交付/归档',
};

/**
 * Pure deterministic layout engine supporting single-side right tree and left-right split mindmap.
 * Preserved for direct contract unit tests.
 */
export function computeMindmapLayout(
  projectId: string,
  files: FileNodeDTO[],
  mode: MindmapLayoutMode
): PositionedNode[] {
  const visible = files.filter((f) => !f.hidden);
  const out: PositionedNode[] = [{ id: `project:${projectId}`, x: 0, y: 0, side: 'center' }];

  const X_STEP = 320;
  const Y_STEP = 112;

  if (mode === 'right-tree') {
    const startY = -((visible.length - 1) * Y_STEP) / 2;
    visible.forEach((f, idx) => {
      out.push({
        id: f.id,
        x: X_STEP,
        y: Math.round(startY + idx * Y_STEP),
        side: 'right',
      });
    });
    return out;
  }

  const rightFiles: FileNodeDTO[] = [];
  const leftFiles: FileNodeDTO[] = [];
  visible.forEach((f, idx) => {
    if (idx % 2 === 0) rightFiles.push(f);
    else leftFiles.push(f);
  });

  const rightStartY = -((rightFiles.length - 1) * Y_STEP) / 2;
  rightFiles.forEach((f, idx) => {
    out.push({
      id: f.id,
      x: X_STEP,
      y: Math.round(rightStartY + idx * Y_STEP),
      side: 'right',
    });
  });

  const leftStartY = -((leftFiles.length - 1) * Y_STEP) / 2;
  leftFiles.forEach((f, idx) => {
    out.push({
      id: f.id,
      x: -X_STEP,
      y: Math.round(leftStartY + idx * Y_STEP),
      side: 'left',
    });
  });

  return out;
}

export interface ProjectRootNodeData extends Record<string, unknown> {
  project: ProjectDTO;
  fileCount: number;
  dirCount: number;
  fsSyncEnabled: boolean;
  isDropTarget?: boolean;
}

export interface FolderBranchNodeData extends Record<string, unknown> {
  branchKey: string;
  relPath: string;
  label: string;
  subLabel: string;
  fileNode?: FileNodeDTO;
  childCount: number;
  collapsed: boolean;
  side: 'left' | 'right';
  isRoleBranch: boolean;
  hasFrozenChild: boolean;
  selected: boolean;
  isDropTarget?: boolean;
}

export interface FileLeafNodeData extends Record<string, unknown> {
  file: FileNodeDTO;
  side: 'left' | 'right';
  dimmed: boolean;
  selected: boolean;
}

interface TreeItem {
  id: string;
  kind: 'folder' | 'file';
  relPath: string;
  label: string;
  subLabel: string;
  fileNode?: FileNodeDTO;
  isRoleBranch: boolean;
  hasFrozenChild: boolean;
  children: TreeItem[];
}

function countDescendants(item: TreeItem): number {
  let count = 0;
  for (const ch of item.children) {
    count += 1 + countDescendants(ch);
  }
  return count;
}

function buildDirectoryTree(files: FileNodeDTO[]): TreeItem[] {
  const visible = files.filter((f) => !f.hidden);
  const folderMap = new Map<string, TreeItem>();
  const roots: TreeItem[] = [];

  const ensureFolder = (dirRelPath: string, explicitNode?: FileNodeDTO): TreeItem => {
    const existing = folderMap.get(dirRelPath);
    if (existing) {
      if (explicitNode && !existing.fileNode) {
        existing.fileNode = explicitNode;
        existing.id = `dir:${explicitNode.id}`;
        existing.label = explicitNode.displayAlias || dirRelPath.split('/').pop() || dirRelPath;
      }
      return existing;
    }
    const segName = dirRelPath.split('/').pop() || dirRelPath;
    const item: TreeItem = {
      id: explicitNode ? `dir:${explicitNode.id}` : `vdir:${dirRelPath}`,
      kind: 'folder',
      relPath: dirRelPath,
      label: explicitNode?.displayAlias || segName,
      subLabel: dirRelPath,
      fileNode: explicitNode,
      isRoleBranch: false,
      hasFrozenChild: false,
      children: [],
    };
    folderMap.set(dirRelPath, item);

    const slash = dirRelPath.lastIndexOf('/');
    if (slash > 0) {
      const parentPath = dirRelPath.slice(0, slash);
      const parentItem = ensureFolder(parentPath);
      parentItem.children.push(item);
    } else {
      roots.push(item);
    }
    return item;
  };

  // Register explicit directories first (sorted by depth)
  visible
    .filter((f) => f.isDir)
    .sort((a, b) => a.relPath.split('/').length - b.relPath.split('/').length || a.relPath.localeCompare(b.relPath))
    .forEach((d) => {
      ensureFolder(d.relPath, d);
    });

  // Register file leaves under their parent directories (or root if top-level file)
  visible
    .filter((f) => !f.isDir)
    .sort((a, b) => a.relPath.localeCompare(b.relPath))
    .forEach((f) => {
      const leaf: TreeItem = {
        id: `file:${f.id}`,
        kind: 'file',
        relPath: f.relPath,
        label: f.displayAlias || f.relPath.split('/').pop() || f.relPath,
        subLabel: f.relPath,
        fileNode: f,
        isRoleBranch: false,
        hasFrozenChild: f.lifecycle === 'frozen',
        children: [],
      };
      const slash = f.relPath.lastIndexOf('/');
      if (slash > 0) {
        const parentPath = f.relPath.slice(0, slash);
        const parentFolder = ensureFolder(parentPath);
        parentFolder.children.push(leaf);
        if (f.lifecycle === 'frozen') {
          let curPath: string | null = parentPath;
          while (curPath) {
            const folder = folderMap.get(curPath);
            if (folder) folder.hasFrozenChild = true;
            const idx = curPath.lastIndexOf('/');
            curPath = idx > 0 ? curPath.slice(0, idx) : null;
          }
        }
      } else {
        roots.push(leaf);
      }
    });

  return roots;
}

function buildRoleTree(files: FileNodeDTO[]): TreeItem[] {
  const visibleFiles = files.filter((f) => !f.hidden && !f.isDir);
  const buckets = new Map<FileRole, FileNodeDTO[]>();
  visibleFiles.forEach((f) => {
    const arr = buckets.get(f.role) ?? [];
    arr.push(f);
    buckets.set(f.role, arr);
  });

  const roots: TreeItem[] = [];
  (Object.keys(ROLE_LABELS) as FileRole[]).forEach((role) => {
    const items = buckets.get(role);
    if (!items || items.length === 0) return;
    roots.push({
      id: `role:${role}`,
      kind: 'folder',
      relPath: role,
      label: ROLE_LABELS[role],
      subLabel: `${items.length} 个文件`,
      isRoleBranch: true,
      hasFrozenChild: items.some((f) => f.lifecycle === 'frozen'),
      children: items.map((f) => ({
        id: `file:${f.id}`,
        kind: 'file',
        relPath: f.relPath,
        label: f.displayAlias || f.relPath.split('/').pop() || f.relPath,
        subLabel: f.relPath,
        fileNode: f,
        isRoleBranch: false,
        hasFrozenChild: f.lifecycle === 'frozen',
        children: [],
      })),
    });
  });
  return roots;
}

export interface BuildMindmapGraphInput {
  project: ProjectDTO;
  files: FileNodeDTO[];
  relations: FileRelationDTO[];
  layoutMode: MindmapLayoutMode;
  groupBy: MindmapGroupBy;
  collapsedNodeIds: string[];
  matchedIds: Set<string>;
  selectedFileId: string | null;
  fsSyncEnabled: boolean;
  dropTargetId: string | null;
}

export function buildMindmapGraph(input: BuildMindmapGraphInput): {
  nodes: Node[];
  edges: Edge[];
} {
  const {
    project,
    files,
    relations,
    layoutMode,
    groupBy,
    collapsedNodeIds,
    matchedIds,
    selectedFileId,
    fsSyncEnabled,
    dropTargetId,
  } = input;

  const collapsedSet = new Set(collapsedNodeIds);
  const treeRoots = groupBy === 'directory' ? buildDirectoryTree(files) : buildRoleTree(files);

  const NODE_UNIT_H = 114;
  const X_ROOT_TO_L1 = 290;
  const X_LEVEL_STEP = 285;

  const measureHeight = (item: TreeItem): number => {
    if (item.kind === 'file' || collapsedSet.has(item.id) || item.children.length === 0) {
      return NODE_UNIT_H;
    }
    const sum = item.children.reduce((acc, ch) => acc + measureHeight(ch), 0);
    return Math.max(NODE_UNIT_H, sum);
  };

  const rootNodeId = `project:${project.id}`;
  const nodes: Node[] = [
    {
      id: rootNodeId,
      type: 'projectRoot',
      position: { x: 0, y: 0 },
      draggable: false,
      data: {
        project,
        fileCount: files.filter((f) => !f.hidden && !f.isDir).length,
        dirCount: files.filter((f) => !f.hidden && f.isDir).length,
        fsSyncEnabled,
        isDropTarget: dropTargetId === rootNodeId,
      } satisfies ProjectRootNodeData,
    },
  ];

  const edges: Edge[] = [];
  const visibleFileNodeIds = new Map<string, { flowId: string; side: 'left' | 'right' }>();

  const placeSubtree = (
    item: TreeItem,
    parentId: string,
    depth: number,
    centerY: number,
    side: 'left' | 'right'
  ) => {
    const dirSign = side === 'left' ? -1 : 1;
    const x = dirSign * (X_ROOT_TO_L1 + (depth - 1) * X_LEVEL_STEP);
    const y = Math.round(centerY);

    if (item.kind === 'folder') {
      const collapsed = collapsedSet.has(item.id);
      nodes.push({
        id: item.id,
        type: 'folderBranch',
        position: { x, y },
        draggable: fsSyncEnabled && !item.isRoleBranch && Boolean(item.fileNode),
        data: {
          branchKey: item.id,
          relPath: item.relPath,
          label: item.label,
          subLabel: item.subLabel,
          fileNode: item.fileNode,
          childCount: countDescendants(item),
          collapsed,
          side,
          isRoleBranch: item.isRoleBranch,
          hasFrozenChild: item.hasFrozenChild,
          selected: Boolean(item.fileNode && selectedFileId === item.fileNode.id),
          isDropTarget: dropTargetId === item.id,
        } satisfies FolderBranchNodeData,
      });
    } else if (item.fileNode) {
      visibleFileNodeIds.set(item.fileNode.id, { flowId: item.id, side });
      nodes.push({
        id: item.id,
        type: 'fileLeaf',
        position: { x, y },
        draggable: fsSyncEnabled && groupBy === 'directory',
        data: {
          file: item.fileNode,
          side,
          dimmed: !matchedIds.has(item.fileNode.id),
          selected: selectedFileId === item.fileNode.id,
        } satisfies FileLeafNodeData,
      });
    }

    // Structural mindmap Bezier branch connector
    edges.push({
      id: `tree:${parentId}->${item.id}`,
      source: parentId,
      target: item.id,
      sourceHandle: side === 'left' ? 'left-out' : 'right-out',
      targetHandle: side === 'left' ? 'right-in' : 'left-in',
      type: 'default',
      style: {
        stroke: '#8a95a8',
        strokeWidth: depth === 1 ? 2.4 : 1.8,
      },
    });

    if (item.kind === 'folder' && !collapsedSet.has(item.id) && item.children.length > 0) {
      const totalH = item.children.reduce((acc, ch) => acc + measureHeight(ch), 0);
      let cursorY = centerY - totalH / 2;
      item.children.forEach((ch) => {
        const chH = measureHeight(ch);
        placeSubtree(ch, item.id, depth + 1, cursorY + chH / 2, side);
        cursorY += chH;
      });
    }
  };

  // Partition branches between right and left
  const rightBranches: TreeItem[] = [];
  const leftBranches: TreeItem[] = [];

  if (layoutMode === 'right-tree') {
    rightBranches.push(...treeRoots);
  } else {
    let rightH = 0;
    let leftH = 0;
    treeRoots.forEach((branch) => {
      const h = measureHeight(branch);
      if (rightH <= leftH) {
        rightBranches.push(branch);
        rightH += h;
      } else {
        leftBranches.push(branch);
        leftH += h;
      }
    });
  }

  const placeSide = (branches: TreeItem[], side: 'left' | 'right') => {
    const totalH = branches.reduce((acc, b) => acc + measureHeight(b), 0);
    let cursorY = -totalH / 2;
    branches.forEach((b) => {
      const h = measureHeight(b);
      placeSubtree(b, rootNodeId, 1, cursorY + h / 2, side);
      cursorY += h;
    });
  };

  placeSide(rightBranches, 'right');
  placeSide(leftBranches, 'left');

  // Overlay semantic cross-branch relation edges directly on the canvas
  relations.forEach((r) => {
    const src = visibleFileNodeIds.get(r.sourceRefId);
    const tgt = visibleFileNodeIds.get(r.targetRefId);
    if (!src || !tgt) return;
    const color = RELATION_COLORS[r.relationType] || '#6d5dfc';
    edges.push({
      id: `rel:${r.id}`,
      source: src.flowId,
      target: tgt.flowId,
      sourceHandle: src.side === 'left' ? 'left-rel' : 'right-rel',
      targetHandle: tgt.side === 'left' ? 'left-rel' : 'right-rel',
      type: 'default',
      animated: false,
      label: `[${RELATION_LABELS[r.relationType]}]${r.label ? ` ${r.label}` : ''}`,
      labelStyle: {
        fill: color,
        fontSize: 11,
        fontWeight: 600,
      },
      labelBgStyle: {
        fill: '#e0e5ec',
        fillOpacity: 0.94,
      },
      labelBgPadding: [6, 3],
      labelBgBorderRadius: 999,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color,
        width: 16,
        height: 16,
      },
      style: {
        stroke: color,
        strokeWidth: 2,
        strokeDasharray: '6 4',
      },
    });
  });

  return { nodes, edges };
}
