import type { FileNodeDTO, FileRelationDTO, FileRole, RelationProposalDTO, RelationType } from '../types/zoyrn';

export interface StandardDirSpec {
  dirName: string;
  label: string;
  defaultRole: FileRole;
  description: string;
}

/** Fixed 7-tier engineering directory skeleton enforced across every Zoyrn project. */
export const STANDARD_PROJECT_DIRS: StandardDirSpec[] = [
  {
    dirName: '01_Spec',
    label: '01 · 需求与规格',
    defaultRole: 'input_spec',
    description: '需求书、指标定义、协议规范与输入基线',
  },
  {
    dirName: '02_Reference',
    label: '02 · 参考资料',
    defaultRole: 'reference',
    description: '芯片手册、论文、行业标准与参考设计',
  },
  {
    dirName: '03_Design',
    label: '03 · 工程设计',
    defaultRole: 'design_code',
    description: '原理图、PCB、RTL、固件、软件源码与结构图',
  },
  {
    dirName: '04_Sim_Exp',
    label: '04 · 仿真与实验',
    defaultRole: 'sim_exp',
    description: 'SPICE/热/电磁仿真、算法实验与中间数据',
  },
  {
    dirName: '05_Test_Verify',
    label: '05 · 测试与验证',
    defaultRole: 'test_report',
    description: '测试报告、示波器波形、校准记录与验收数据',
  },
  {
    dirName: '06_Issue_Change',
    label: '06 · 问题与变更',
    defaultRole: 'change_issue',
    description: '缺陷追踪、ECO/ECN 变更单与评审整改记录',
  },
  {
    dirName: '07_Deliverable',
    label: '07 · 交付与归档',
    defaultRole: 'deliverable',
    description: 'Gerber、BOM、发布固件、结题论文与定稿包',
  },
];

const STANDARD_DIR_MAP = new Map(STANDARD_PROJECT_DIRS.map((s) => [s.dirName, s]));

export function isStandardRootDir(relPath: string): boolean {
  return STANDARD_DIR_MAP.has(relPath);
}

export function isInsideStandardSkeleton(relPath: string): boolean {
  const top = relPath.split('/')[0] ?? '';
  return STANDARD_DIR_MAP.has(top);
}

export function inferRoleFromStandardPath(relPath: string): FileRole | null {
  const top = relPath.split('/')[0] ?? '';
  return STANDARD_DIR_MAP.get(top)?.defaultRole ?? null;
}

export function validateUnderStandardSkeleton(
  relPath: string,
  allowExactRoot: boolean
): { ok: true } | { ok: false; error: string } {
  const top = relPath.split('/')[0] ?? '';
  if (!STANDARD_DIR_MAP.has(top)) {
    return {
      ok: false,
      error: `规范目录骨架已锁定：顶级目录仅允许 01_Spec ~ 07_Deliverable，禁止在根目录新建或移出到「${top}」`,
    };
  }
  if (!allowExactRoot && !relPath.includes('/')) {
    return {
      ok: false,
      error: '规范目录骨架已锁定：文件或移动目标必须归位到 01_Spec ~ 07_Deliverable 内部',
    };
  }
  return { ok: true };
}

export function createStandardDirNodes(
  projectId: string,
  rootId = 'r-1',
  now = new Date().toISOString()
): FileNodeDTO[] {
  return STANDARD_PROJECT_DIRS.map((spec, idx) => ({
    id: `d-std-${projectId}-${idx + 1}`,
    projectId,
    rootId,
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
  }));
}

function inferRelationType(srcRel: string, tgtRel: string): { type: RelationType; label: string } {
  const s = srcRel.split('/')[0] ?? '';
  const t = tgtRel.split('/')[0] ?? '';
  if (s === '05_Test_Verify' && (t === '04_Sim_Exp' || t === '03_Design' || t === '01_Spec')) {
    return { type: 'verifies', label: '实测验证上游设计/指标' };
  }
  if (s === '06_Issue_Change') {
    return { type: 'resolves', label: '问题整改关联' };
  }
  if (s === '07_Deliverable' || (s === '04_Sim_Exp' && t === '03_Design')) {
    return { type: 'produces', label: '产出/生成产物' };
  }
  if (t === '01_Spec' || t === '02_Reference') {
    return { type: 'references', label: '依据规格/参考资料' };
  }
  return { type: 'references', label: '文档双向引用' };
}

function stemKey(relPath: string): string {
  const fname = relPath.split('/').pop() ?? relPath;
  const dot = fname.lastIndexOf('.');
  return (dot > 0 ? fname.slice(0, dot) : fname).toLowerCase();
}

export function extractWikilinks(content: string): Array<{ target: string; label?: string }> {
  const out: Array<{ target: string; label?: string }> = [];
  const re = /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const target = m[1].trim();
    const label = m[2]?.trim();
    if (target) out.push({ target, label: label || undefined });
  }
  return out;
}

/**
 * Pure offline [[wikilink]] parser + opt-in AI semantic relation discovery for browser/sandbox parity
 * with Rust `relations_ai::discover_relation_proposals`.
 */
export function discoverRelationsInBrowser(
  files: FileNodeDTO[],
  fileContents: Record<string, string>,
  existingRelations: FileRelationDTO[],
  includeAi: boolean
): RelationProposalDTO[] {
  const nonDirs = files.filter((f) => !f.isDir && !f.hidden);
  const seenPairs = new Set(existingRelations.map((r) => `${r.sourceRefId}->${r.targetRefId}`));
  const lookup = new Map<string, FileNodeDTO>();

  nonDirs.forEach((f) => {
    const fname = (f.relPath.split('/').pop() ?? f.relPath).toLowerCase();
    lookup.set(f.relPath.toLowerCase(), f);
    lookup.set(fname, f);
    lookup.set(stemKey(f.relPath), f);
    if (f.displayAlias?.trim()) {
      lookup.set(f.displayAlias.trim().toLowerCase(), f);
    }
  });

  const proposals: RelationProposalDTO[] = [];
  let seq = 0;

  nonDirs.forEach((src) => {
    const body = `${fileContents[src.id] ?? ''}\n${src.note ?? ''}`.trim();
    if (!body) return;

    // 1. Explicit Obsidian [[wikilink]] extraction (pure offline)
    extractWikilinks(body).forEach(({ target, label }) => {
      const key = target.toLowerCase();
      const noExt = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : key;
      const tgt = lookup.get(key) ?? lookup.get(noExt);
      if (!tgt || tgt.id === src.id) return;
      const pairKey = `${src.id}->${tgt.id}`;
      if (seenPairs.has(pairKey)) return;
      seenPairs.add(pairKey);
      const inferred = inferRelationType(src.relPath, tgt.relPath);
      seq += 1;
      proposals.push({
        id: `prop-wl-${seq}`,
        sourceRefId: src.id,
        sourceRelPath: src.relPath,
        targetRefId: tgt.id,
        targetRelPath: tgt.relPath,
        relationType: inferred.type,
        label: label || inferred.label,
        evidence: `检测到 Obsidian 双链 [[${target}]]`,
        origin: 'wikilink',
      });
    });

    // 2. Opt-in AI semantic cross-document mention discovery
    if (includeAi) {
      const lowerBody = body.toLowerCase();
      nonDirs.forEach((tgt) => {
        if (tgt.id === src.id) return;
        const pairKey = `${src.id}->${tgt.id}`;
        if (seenPairs.has(pairKey)) return;
        const tgtFname = (tgt.relPath.split('/').pop() ?? tgt.relPath).toLowerCase();
        const tgtStem = stemKey(tgt.relPath);
        let matched: string | null = null;
        if (tgtFname.length >= 5 && lowerBody.includes(tgtFname)) {
          matched = tgtFname;
        } else if (tgtStem.length >= 5 && lowerBody.includes(tgtStem)) {
          matched = tgtStem;
        }
        if (matched) {
          seenPairs.add(pairKey);
          const inferred = inferRelationType(src.relPath, tgt.relPath);
          seq += 1;
          proposals.push({
            id: `prop-ai-${seq}`,
            sourceRefId: src.id,
            sourceRelPath: src.relPath,
            targetRefId: tgt.id,
            targetRelPath: tgt.relPath,
            relationType: inferred.type,
            label: inferred.label,
            evidence: `AI 语义扫描：正文提及「${matched}」`,
            origin: 'ai_inferred',
          });
        }
      });
    }
  });

  return proposals;
}
