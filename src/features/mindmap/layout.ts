import type { FileNodeDTO } from '../../types/slogan';

export type MindmapLayoutMode = 'right-tree' | 'split-lr';

export interface PositionedNode {
  id: string;
  x: number;
  y: number;
  side: 'center' | 'left' | 'right';
}

/**
 * Pure deterministic layout engine supporting single-side right tree and left-right split mindmap.
 * Keeps generous spacing (>= 40px gap) so Neumorphic dual shadows never pollute neighboring cards.
 */
export function computeMindmapLayout(
  projectId: string,
  files: FileNodeDTO[],
  mode: MindmapLayoutMode
): PositionedNode[] {
  const visible = files.filter((f) => !f.hidden);
  const out: PositionedNode[] = [{ id: `project:${projectId}`, x: 0, y: 0, side: 'center' }];

  const X_STEP = 340;
  const Y_STEP = 116;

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

  // split-lr: alternate files evenly between right and left branches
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
