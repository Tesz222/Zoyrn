import React, { useMemo, useState } from 'react';
import { Eye, GitBranch, Link2, RotateCcw, RotateCw, EyeOff } from 'lucide-react';
import { useSloganStore, type FocusFilterMode } from '../../stores/useSloganStore';
import { computeMindmapLayout } from './layout';
import { LifecycleBadge, RaisedButton, RecessedInput, SoftCard } from '../../components/Neumorphic';
import type { FileLifecycle, FileRole, RelationType } from '../../types/slogan';

const RELATION_LABELS: Record<RelationType, string> = {
  references: '依据/参考',
  produces: '产出/生成',
  verifies: '验证/测试',
  supersedes: '演进/替代',
  resolves: '整改/问题',
};

const ROLE_LABELS: Record<FileRole, string> = {
  input_spec: '输入/规格',
  reference: '参考/资料',
  design_code: '设计/源码',
  sim_exp: '仿真/实验',
  test_report: '测试/报告',
  change_issue: '变更/问题',
  deliverable: '交付/归档',
};

export const MindmapPage: React.FC = () => {
  const {
    projects,
    selectedProjectId,
    files,
    relations,
    selectedFileId,
    mindmapLayout,
    focusFilter,
    undoStack,
    redoStack,
    selectProject,
    selectFile,
    setMindmapLayout,
    setFocusFilter,
    updateFileMeta,
    addRelation,
    undoMindmap,
    redoMindmap,
    setPreviewFileId,
  } = useSloganStore();

  const [relTarget, setRelTarget] = useState('');
  const [relType, setRelType] = useState<RelationType>('references');
  const [relLabel, setRelLabel] = useState('');

  const project = projects.find((p) => p.id === selectedProjectId) ?? projects[0];
  const projectFiles = useMemo(
    () => files.filter((f) => f.projectId === project?.id),
    [files, project?.id]
  );
  const projectRelations = useMemo(
    () => relations.filter((r) => r.projectId === project?.id),
    [relations, project?.id]
  );

  // Focus filter computation
  const matchedIds = useMemo(() => {
    if (focusFilter === 'all') return new Set(projectFiles.map((f) => f.id));
    if (focusFilter === 'living' || focusFilter === 'frozen') {
      return new Set(projectFiles.filter((f) => f.lifecycle === focusFilter).map((f) => f.id));
    }
    if (focusFilter === 'recent_7d') {
      const cutoff = Date.now() - 7 * 86400 * 1000;
      return new Set(projectFiles.filter((f) => Date.parse(f.updatedAt) >= cutoff).map((f) => f.id));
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
    return new Set(projectFiles.map((f) => f.id));
  }, [focusFilter, projectFiles, projectRelations, selectedFileId]);

  const positioned = useMemo(
    () => (project ? computeMindmapLayout(project.id, projectFiles, mindmapLayout) : []),
    [project, projectFiles, mindmapLayout]
  );

  const selectedFile = projectFiles.find((f) => f.id === selectedFileId) ?? null;

  if (!project) {
    return (
      <SoftCard>
        <h2>尚未选择项目</h2>
        <p style={{ color: 'var(--text-secondary)' }}>请先在「项目」页新建项目并挂载本地目录。</p>
      </SoftCard>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, height: '100%' }}>
      {/* Mindmap Toolbar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <select
          aria-label="选择导图项目"
          className="neu-select"
          style={{ width: 240 }}
          value={project.id}
          onChange={(e) => selectProject(e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </select>

        <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="布局模式">
          <RaisedButton
            active={mindmapLayout === 'split-lr'}
            onClick={() => setMindmapLayout('split-lr')}
            data-testid="layout-split-lr"
          >
            左右分屏
          </RaisedButton>
          <RaisedButton
            active={mindmapLayout === 'right-tree'}
            onClick={() => setMindmapLayout('right-tree')}
            data-testid="layout-right-tree"
          >
            单侧树状
          </RaisedButton>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="group" aria-label="专注过滤器">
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
            >
              {label}
            </RaisedButton>
          ))}
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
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

      {/* Main Split: Neumorphic Mindmap Canvas + Inspector */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 24, flex: 1, minHeight: 420 }}>
        <SoftCard
          style={{
            position: 'relative',
            overflow: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
          aria-label="工程导图画布"
          data-testid="mindmap-canvas"
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <span className="neu-pill font-mono-tech" style={{ color: 'var(--color-blurple-text)' }}>
                {project.code}
              </span>
              <h2 style={{ margin: '8px 0 2px', fontSize: 20, fontWeight: 600 }}>{project.name}</h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }} className="font-mono-tech">
                影子备份：{project.bkDir} · 布局：{mindmapLayout === 'split-lr' ? '左右分屏' : '单侧树状'}
              </div>
            </div>
            <span className="neu-pill tabular-nums">
              {projectFiles.filter((f) => !f.hidden).length} 节点 · {projectRelations.length} 关系边
            </span>
          </div>

          {/* Mindmap Branch Visualization */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: mindmapLayout === 'split-lr' ? '1fr auto 1fr' : 'auto 1fr',
              gap: 24,
              alignItems: 'center',
              padding: '12px 4px',
            }}
          >
            {mindmapLayout === 'split-lr' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {positioned
                  .filter((p) => p.side === 'left')
                  .map((pos) => {
                    const f = projectFiles.find((x) => x.id === pos.id);
                    if (!f) return null;
                    const dimmed = !matchedIds.has(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`mindmap-node-${f.id}`}
                        onClick={() => selectFile(f.id)}
                        className="neu-card clickable"
                        style={{
                          textAlign: 'left',
                          padding: 16,
                          opacity: dimmed ? 0.35 : 1,
                          boxShadow:
                            selectedFileId === f.id ? 'var(--shadow-pressed)' : 'var(--shadow-raised-sm)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                          <strong style={{ fontWeight: 600 }}>{f.displayAlias || f.relPath}</strong>
                          <LifecycleBadge lifecycle={f.lifecycle} tampered={f.frozenTampered} />
                        </div>
                        <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                          {f.relPath}
                        </div>
                      </button>
                    );
                  })}
              </div>
            )}

            <div
              className="neu-card"
              style={{
                padding: '20px 24px',
                textAlign: 'center',
                minWidth: 180,
              }}
            >
              <GitBranch size={20} style={{ color: 'var(--color-blurple)' }} aria-hidden="true" />
              <div style={{ fontWeight: 600, marginTop: 6 }}>{project.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{project.archetype}</div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {positioned
                .filter((p) => p.side === 'right')
                .map((pos) => {
                  const f = projectFiles.find((x) => x.id === pos.id);
                  if (!f) return null;
                  const dimmed = !matchedIds.has(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      data-testid={`mindmap-node-${f.id}`}
                      onClick={() => selectFile(f.id)}
                      className="neu-card clickable"
                      style={{
                        textAlign: 'left',
                        padding: 16,
                        opacity: dimmed ? 0.35 : 1,
                        boxShadow:
                          selectedFileId === f.id ? 'var(--shadow-pressed)' : 'var(--shadow-raised-sm)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                        <strong style={{ fontWeight: 600 }}>{f.displayAlias || f.relPath}</strong>
                        <LifecycleBadge lifecycle={f.lifecycle} tampered={f.frozenTampered} />
                      </div>
                      <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {f.relPath}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Relations Summary Strip */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 8 }}>
              语义关系边（点击节点可在右侧增删）
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {projectRelations.map((r) => {
                const src = projectFiles.find((f) => f.id === r.sourceRefId);
                const tgt = projectFiles.find((f) => f.id === r.targetRefId);
                return (
                  <span key={r.id} className="neu-pill" style={{ gap: 6 }}>
                    <Link2 size={12} aria-hidden="true" />
                    <span>{src?.displayAlias || src?.relPath}</span>
                    <span style={{ color: 'var(--color-blurple-text)' }}>[{RELATION_LABELS[r.relationType]}]</span>
                    <span>{tgt?.displayAlias || tgt?.relPath}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </SoftCard>

        {/* Right Node Inspector */}
        <aside aria-label="节点属性与辅助面板">
          <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>节点检查器</h3>
            {!selectedFile ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>点击左侧画布中的任意文件节点查看属性与关系。</p>
            ) : (
              <>
                <div>
                  <div style={{ fontWeight: 600 }}>{selectedFile.displayAlias || selectedFile.relPath}</div>
                  <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {selectedFile.relPath}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <RaisedButton
                    variant="primary"
                    onClick={() => setPreviewFileId(selectedFile.id)}
                    data-testid="btn-open-preview"
                  >
                    <Eye size={15} aria-hidden="true" />
                    <span>空格快览</span>
                  </RaisedButton>
                  <RaisedButton
                    onClick={() => updateFileMeta(selectedFile.id, { hidden: true })}
                    data-testid="btn-hide-node"
                  >
                    <EyeOff size={15} aria-hidden="true" />
                    <span>隐藏 (H)</span>
                  </RaisedButton>
                </div>

                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  文件活性
                  <select
                    className="neu-select"
                    style={{ marginTop: 6 }}
                    value={selectedFile.lifecycle}
                    onChange={(e) =>
                      updateFileMeta(selectedFile.id, { lifecycle: e.target.value as FileLifecycle })
                    }
                  >
                    <option value="living">活文件（持续更新 · 进入变更队列）</option>
                    <option value="record">静态记录（一次性档案）</option>
                    <option value="frozen">定稿基线（篡改告警）</option>
                  </select>
                </label>

                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  工程角色
                  <select
                    className="neu-select"
                    style={{ marginTop: 6 }}
                    value={selectedFile.role}
                    onChange={(e) => updateFileMeta(selectedFile.id, { role: e.target.value as FileRole })}
                  >
                    {Object.entries(ROLE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  画布显示别名（不改物理文件名）
                  <RecessedInput
                    style={{ marginTop: 6 }}
                    value={selectedFile.displayAlias ?? ''}
                    onChange={(e) => updateFileMeta(selectedFile.id, { displayAlias: e.target.value })}
                    placeholder="输入显示别名..."
                  />
                </label>

                <div style={{ paddingTop: 6 }}>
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
                        .filter((f) => f.id !== selectedFile.id)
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
                        addRelation(selectedFile.id, relTarget, relType, relLabel);
                        setRelLabel('');
                      }}
                    >
                      添加关系连线
                    </RaisedButton>
                  </div>
                </div>
              </>
            )}
          </SoftCard>
        </aside>
      </div>
    </div>
  );
};
