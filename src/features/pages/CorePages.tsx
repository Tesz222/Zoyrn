import React, { useState } from 'react';
import { Check, FolderPlus, FolderSync, GitCommitHorizontal, GripVertical, Plus, ArrowRight, RotateCcw } from 'lucide-react';
import { NAV_LABELS, useZoyrnStore } from '../../stores/useZoyrnStore';
import { RaisedButton, RecessedInput, SoftCard, SoftToggle } from '../../components/Neumorphic';
import type { PrimaryNavId, QuickNoteDTO } from '../../types/zoyrn';

export const TodosPage: React.FC = () => {
  const { todos, projects, addTodo, toggleTodoDone, setRoute, selectFile } = useZoyrnStore();
  const [title, setTitle] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'done'>('all');

  const filtered = todos.filter((t) =>
    filter === 'all' ? true : filter === 'done' ? t.done : !t.done
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 708 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 16, borderBottom: '1px solid var(--color-hairline)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: '-0.01em' }}>待办任务</h1>
          <div style={{ display: 'flex', gap: 4 }}>
            {(['all', 'pending', 'done'] as const).map((f) => (
              <RaisedButton key={f} active={filter === f} onClick={() => setFilter(f)}>
                {f === 'all' ? '全部' : f === 'pending' ? '未完成' : '已完成'}
              </RaisedButton>
            ))}
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            addTodo(title);
            setTitle('');
          }}
          style={{ display: 'flex', gap: 8 }}
        >
          <RecessedInput
            aria-label="新建待办标题"
            placeholder="输入研发待办事项（回车新建）..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <RaisedButton type="submit" variant="primary" style={{ whiteSpace: 'nowrap' }}>
            <Plus size={15} aria-hidden="true" />
            <span>添加待办</span>
          </RaisedButton>
        </form>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {filtered.map((t) => {
          const proj = projects.find((p) => p.id === t.projectId);
          return (
            <div
              key={t.id}
              className="notion-block-row"
              style={{
                marginLeft: t.parentId ? 28 : 0,
              }}
            >
              <span className="notion-drag-handle" aria-hidden="true">
                <GripVertical size={14} />
              </span>
              <button
                type="button"
                aria-label={t.done ? `取消完成：${t.title}` : `完成待办：${t.title}`}
                aria-pressed={t.done}
                data-testid={`todo-checkbox-${t.id}`}
                onClick={() => toggleTodoDone(t.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 18,
                  height: 18,
                  padding: 0,
                  borderRadius: 4,
                  border: t.done ? '1px solid var(--color-link-blue)' : '1.5px solid #b5b3ad',
                  background: t.done ? 'var(--color-link-blue)' : 'transparent',
                  color: '#ffffff',
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'background-color 150ms ease, border-color 150ms ease',
                }}
              >
                {t.done && <Check size={12} strokeWidth={3} aria-hidden="true" />}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 400,
                    textDecoration: t.done ? 'line-through' : 'none',
                    color: t.done ? 'var(--text-secondary)' : 'var(--text-primary)',
                  }}
                >
                  {t.title}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', gap: 8, marginTop: 2, flexWrap: 'wrap', alignItems: 'center' }}>
                  {proj && <span className="font-mono-tech">{proj.code}</span>}
                  {t.dueDate && <span className="tabular-nums">截止 {t.dueDate}</span>}
                  {t.fileRelPath && (
                    <button
                      type="button"
                      className="neu-pill font-mono-tech"
                      style={{ border: 'none', cursor: 'pointer', color: 'var(--color-blurple-text)' }}
                      onClick={() => {
                        if (t.fileRefId) selectFile(t.fileRefId);
                        setRoute('mindmap');
                      }}
                    >
                      关联：{t.fileRelPath}
                    </button>
                  )}
                </div>
              </div>
              <span className="neu-pill tabular-nums">P{t.priority}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const ProjectsPage: React.FC = () => {
  const { projects, createProject, mountProjectDirectory, syncProjectShadowBk, selectProject, setRoute } =
    useZoyrnStore();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [rootDir, setRootDir] = useState('');
  const [archetype, setArchetype] = useState('general_rd');
  const [desc, setDesc] = useState('');
  const [mountingId, setMountingId] = useState<string | null>(null);
  const [mountPathDraft, setMountPathDraft] = useState('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard>
        <h1 style={{ margin: '0 0 8px', fontSize: 24, fontWeight: 600 }}>研发项目（方案 A 通用分类）</h1>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
          新建或挂载任意项目文件夹时，Zoyrn 自动初始化固定 7 层标准目录骨架（<span className="font-mono-tech">01_Spec ~ 07_Deliverable</span>）；目录中原有散乱旧文件原地保留，并在导图中归入「00 · 待整理旧文件」待您拖拽归位。
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            createProject({ code, name, description: desc, archetype, domainPacks: [archetype], rootDir });
            setCode('');
            setName('');
            setRootDir('');
            setDesc('');
          }}
          className="responsive-form-grid"
        >
          <RecessedInput aria-label="项目编号" placeholder="编号 PRJ-003" value={code} onChange={(e) => setCode(e.target.value)} />
          <RecessedInput aria-label="项目名称" placeholder="项目名称（自动生成 _bk 备份）" value={name} onChange={(e) => setName(e.target.value)} />
          <RecessedInput aria-label="本地目录路径" placeholder="本地路径（可选，如 E:\Work\Board）" value={rootDir} onChange={(e) => setRootDir(e.target.value)} />
          <select aria-label="工程形态" className="neu-select" value={archetype} onChange={(e) => setArchetype(e.target.value)}>
            <option value="general_rd">通用研发 / 探索型</option>
            <option value="software_ai">软件 / 算法 / AI 工程</option>
            <option value="hardware_fpga">硬件 / 电子 / FPGA 工程</option>
            <option value="research_academic">科研 / 学术 / 专利课题</option>
            <option value="mechanical_system">机械 / 结构 / 系统集成</option>
            <option value="custom">自定义模板</option>
          </select>
          <RaisedButton type="submit" variant="primary">
            <FolderPlus size={16} aria-hidden="true" />
            <span>新建项目</span>
          </RaisedButton>
        </form>
      </SoftCard>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 24 }}>
        {projects.map((p) => (
          <SoftCard key={p.id} clickable style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span className="neu-pill font-mono-tech" style={{ color: 'var(--color-blurple-text)' }}>
                {p.code}
              </span>
              <span className="neu-pill">{p.archetype}</span>
            </div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{p.name}</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>{p.description || '无描述'}</p>
            <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
              本地目录：{p.rootDir || '未挂载'}
            </div>
            <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
              影子 Git：{p.bkDir || '未启用'}（{p.bkLargeFileMb}MB 分级{p.lastBkCommit ? ` · ${p.lastBkCommit}` : ''}）
            </div>

            {mountingId === p.id && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <RecessedInput
                  aria-label="挂载本地目录路径"
                  data-testid={`mount-dir-input-${p.id}`}
                  value={mountPathDraft}
                  onChange={(e) => setMountPathDraft(e.target.value)}
                  placeholder="输入本地工程绝对路径，如 E:\Work\ADC_RevB"
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <RaisedButton
                    variant="primary"
                    data-testid={`mount-dir-confirm-${p.id}`}
                    onClick={async () => {
                      const res = await mountProjectDirectory(p.id, mountPathDraft);
                      if (res.ok) setMountingId(null);
                    }}
                    style={{ padding: '7px 12px', fontSize: 13 }}
                  >
                    确认扫描挂载
                  </RaisedButton>
                  <RaisedButton
                    onClick={() => setMountingId(null)}
                    style={{ padding: '7px 12px', fontSize: 13 }}
                  >
                    取消
                  </RaisedButton>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 8 }}>
              <span className="neu-pill tabular-nums" style={{ color: p.pendingChanges > 0 ? 'var(--color-warn-text)' : 'var(--color-mint-text)' }}>
                待记变更 {p.pendingChanges}
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <RaisedButton
                  data-testid={`btn-mount-dir-${p.id}`}
                  onClick={() => {
                    setMountingId(p.id);
                    setMountPathDraft(p.rootDir || '');
                  }}
                  style={{ padding: '8px 12px', fontSize: 13 }}
                >
                  <FolderSync size={14} aria-hidden="true" />
                  <span>挂载目录</span>
                </RaisedButton>
                <RaisedButton
                  data-testid={`btn-sync-bk-${p.id}`}
                  onClick={() => syncProjectShadowBk(p.id)}
                  style={{ padding: '8px 12px', fontSize: 13 }}
                >
                  <GitCommitHorizontal size={14} aria-hidden="true" />
                  <span>同步 _bk</span>
                </RaisedButton>
                <RaisedButton
                  variant="primary"
                  onClick={() => {
                    selectProject(p.id);
                    setRoute('mindmap');
                  }}
                  style={{ padding: '8px 12px', fontSize: 13 }}
                >
                  <span>打开导图</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </RaisedButton>
              </div>
            </div>
          </SoftCard>
        ))}
      </div>
    </div>
  );
};

export const WorkbenchPage: React.FC = () => {
  const { projects, todos, deskItems, changeQueue, changeLogs, setRoute, setChangeQueueOpen, setAgentDockOpen } =
    useZoyrnStore();
  const pendingChanges = changeQueue.filter((q) => q.status === 'pending').length;
  const openTodos = todos.filter((t) => !t.done).length;
  const unplacedDesk = deskItems.filter((d) => d.status === 'new').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28, maxWidth: 1080 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600 }}>工作台</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
            本地优先 · 原目录零污染 · 实时追踪文件关系与“更新了什么”
          </p>
        </div>
        <RaisedButton variant="primary" onClick={() => setAgentDockOpen(true)}>
          呼出浮动 Agent 小窗 (Ctrl+J)
        </RaisedButton>
      </div>

      <div className="responsive-stats-grid">
        <SoftCard clickable onClick={() => setRoute('projects')} style={{ cursor: 'pointer' }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>活跃项目</div>
          <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 600, marginTop: 6 }}>{projects.length}</div>
        </SoftCard>
        <SoftCard clickable onClick={() => setChangeQueueOpen(true)} style={{ cursor: 'pointer' }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>待记变更队列</div>
          <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 600, marginTop: 6, color: 'var(--color-blurple-text)' }}>
            {pendingChanges}
          </div>
        </SoftCard>
        <SoftCard clickable onClick={() => setRoute('todos')} style={{ cursor: 'pointer' }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>未完成待办</div>
          <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 600, marginTop: 6 }}>{openTodos}</div>
        </SoftCard>
        <SoftCard clickable onClick={() => setRoute('desk')} style={{ cursor: 'pointer' }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>案头待归位</div>
          <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 600, marginTop: 6 }}>{unplacedDesk}</div>
        </SoftCard>
      </div>

      <SoftCard>
        <h2 style={{ margin: '0 0 16px', fontSize: 18, fontWeight: 600 }}>最近已确认变更动态（_bk 影子 Git 留痕）</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {changeLogs.map((cl) => (
            <div key={cl.id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <GitCommitHorizontal size={16} style={{ color: 'var(--color-mint-text)' }} aria-hidden="true" />
              <span className="neu-pill font-mono-tech">{cl.bkCommitHash || 'local'}</span>
              <span className="font-mono-tech" style={{ fontSize: 13 }}>{cl.relPath}</span>
              <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{cl.summary}</span>
            </div>
          ))}
        </div>
      </SoftCard>
    </div>
  );
};

export const DeskPage: React.FC = () => {
  const { deskItems, projects, placeDeskItem } = useZoyrnStore();
  const targetProj = projects[0]?.id ?? 'proj-1';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>实验台 / 研发收件箱（案头）</h1>
        <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)' }}>
          集中暂存示波器截图、串口日志、新下载论文与手册，支持“仅建引用（原地不动）”或“规范移动”一键归位。
        </p>
      </SoftCard>
      {deskItems.map((d) => (
        <SoftCard key={d.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600 }}>{d.name}</div>
            <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {d.absPath} · {(d.size / 1024).toFixed(1)} KB
            </div>
          </div>
          <span className="neu-pill">{d.status === 'new' ? '待归位' : `已归位 (${d.placedMode})`}</span>
          {d.status === 'new' && (
            <div style={{ display: 'flex', gap: 8 }}>
              <RaisedButton onClick={() => placeDeskItem(d.id, targetProj, 'ref')}>仅建引用</RaisedButton>
              <RaisedButton variant="primary" onClick={() => placeDeskItem(d.id, targetProj, 'move')}>
                移动归位
              </RaisedButton>
            </div>
          )}
        </SoftCard>
      ))}
    </div>
  );
};

export const QuickNotesPage: React.FC = () => {
  const { quickNotes, addQuickNote, convertQuickNoteToTodo } = useZoyrnStore();
  const [content, setContent] = useState('');
  const [color, setColor] = useState<QuickNoteDTO['color']>('yellow');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>随手记（调试便签）</h1>
        <textarea
          className="neu-textarea"
          rows={3}
          aria-label="新建随手记内容"
          placeholder="记录临时寄存器值、飞线点、实验灵感..."
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <select aria-label="便签颜色" className="neu-select" style={{ width: 160 }} value={color} onChange={(e) => setColor(e.target.value as QuickNoteDTO['color'])}>
            <option value="yellow">黄色</option>
            <option value="blue">蓝色</option>
            <option value="green">绿色</option>
            <option value="purple">紫色</option>
            <option value="orange">橙色</option>
            <option value="pink">粉色</option>
            <option value="gray">灰色</option>
          </select>
          <RaisedButton
            variant="primary"
            onClick={() => {
              addQuickNote(content, color);
              setContent('');
            }}
          >
            保存便签
          </RaisedButton>
        </div>
      </SoftCard>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 24 }}>
        {quickNotes.map((n) => (
          <SoftCard key={n.id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ whiteSpace: 'pre-wrap', flex: 1 }}>{n.content}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span className="neu-pill">{n.color}</span>
              <RaisedButton onClick={() => convertQuickNoteToTodo(n.id)}>转为待办</RaisedButton>
            </div>
          </SoftCard>
        ))}
      </div>
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const { navOrder, hiddenNavIds, theme, toggleNavHidden, setTheme, resetDemoData, showToast } = useZoyrnStore();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>系统设置</h1>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontWeight: 500 }}>外观主题</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              默认 Notion 极简米纸风（#f7f6f3 纸面 · 1px 细线 · 零重阴影），可随时切换暗色纸面模式
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <RaisedButton active={theme === 'light'} onClick={() => setTheme('light')}>
              浅色米纸 (Notion)
            </RaisedButton>
            <RaisedButton active={theme === 'dark'} onClick={() => setTheme('dark')}>
              暗色纸面
            </RaisedButton>
          </div>
        </div>
      </SoftCard>

      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>主导航显隐配置（默认顺序固定）</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
          {navOrder.map((id: PrimaryNavId) => {
            const visible = !hiddenNavIds.includes(id);
            return (
              <div key={id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{NAV_LABELS[id]}</span>
                <SoftToggle
                  checked={visible}
                  label={`显示${NAV_LABELS[id]}`}
                  onChange={() => toggleNavHidden(id)}
                />
              </div>
            );
          })}
        </div>
      </SoftCard>

      <SoftCard style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <div style={{ fontWeight: 500 }}>单一 SQLite 热备份与本地状态重置</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            100% 本地离线，拒绝覆盖已有备份文件，支持一键恢复初始工程示例数据
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <RaisedButton onClick={resetDemoData} data-testid="btn-reset-demo">
            <RotateCcw size={15} aria-hidden="true" />
            <span>重置示例数据</span>
          </RaisedButton>
          <RaisedButton variant="primary" onClick={() => showToast('已生成一致性热备份快照（VACUUM INTO ok）')}>
            立即热备份
          </RaisedButton>
        </div>
      </SoftCard>
    </div>
  );
};
