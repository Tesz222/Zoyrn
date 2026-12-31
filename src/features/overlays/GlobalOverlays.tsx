import React, { useEffect, useState } from 'react';
import { Bot, Copy, X, Search, GitCommitHorizontal, Sparkles } from 'lucide-react';
import { useSloganStore } from '../../stores/useSloganStore';
import { invokeReadFilePreview, type FilePreviewResult } from '../../lib/ipc';
import { LifecycleBadge, RaisedButton, RecessedInput, SoftCard } from '../../components/Neumorphic';

export const GlobalOverlays: React.FC = () => {
  const {
    searchOpen,
    previewFileId,
    changeQueueOpen,
    agentDockOpen,
    shortcutHelpOpen,
    files,
    fileContents,
    projects,
    selectedProjectId,
    selectedFileId,
    changeQueue,
    agentProposals,
    toastMessage,
    setSearchOpen,
    setPreviewFileId,
    setChangeQueueOpen,
    setAgentDockOpen,
    setShortcutHelpOpen,
    setRoute,
    selectFile,
    searchGlobal,
    commitChangeItem,
    generateAgentProposal,
    applyAgentProposal,
    showToast,
  } = useSloganStore();

  const [query, setQuery] = useState('');
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [includeDiff, setIncludeDiff] = useState(true);
  const [previewData, setPreviewData] = useState<FilePreviewResult | null>(null);

  const previewFile = files.find((f) => f.id === previewFileId);
  const pendingQueue = changeQueue.filter((q) => q.status === 'pending');
  const activeProj = projects.find((p) => p.id === selectedProjectId);
  const activeFile = files.find((f) => f.id === selectedFileId);
  const hits = searchOpen ? searchGlobal(query) : [];

  useEffect(() => {
    let cancelled = false;
    if (!previewFile) {
      setPreviewData(null);
      return;
    }
    const proj = projects.find((p) => p.id === previewFile.projectId);
    const rootDir = proj?.rootDir || (proj?.bkDir ? proj.bkDir.replace(/_bk$/, '') : 'E:/Work');
    const queuedDiff = changeQueue.find((q) => q.fileRefId === previewFile.id)?.diffPreview;
    const savedBody = fileContents[previewFile.id];
    const fallback =
      savedBody ??
      queuedDiff ??
      `# 预览：${previewFile.relPath}\n\n备注：${previewFile.note || '无备注'}\n（桌面端将直接读取本地磁盘文本 / RTL / SPICE / 图片元数据）`;

    invokeReadFilePreview(rootDir, previewFile.relPath, fallback)
      .then((res) => {
        if (!cancelled) setPreviewData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewData({
            relPath: previewFile.relPath,
            kind: 'text',
            sizeBytes: previewFile.size,
            truncated: false,
            content: `${fallback}\n\n[磁盘读取提示] ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [previewFile?.id, previewFile?.relPath, projects, changeQueue, fileContents]);

  return (
    <>
      {/* 1. Global Penetration Search (Ctrl+F / Ctrl+K) */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="全局穿透搜索"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.28)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 50,
            padding: 24,
          }}
          onClick={() => setSearchOpen(false)}
        >
          <SoftCard
            className="notion-popover"
            style={{ width: 'min(640px, 100%)', display: 'flex', flexDirection: 'column', gap: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Search size={18} aria-hidden="true" />
              <RecessedInput
                autoFocus
                aria-label="搜索项目、文件、批注、知识库、待办、通讯录"
                data-testid="global-search-input"
                placeholder="穿透搜索项目、文件、批注、变更、知识库、资料库、待办、通讯录..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <RaisedButton aria-label="关闭搜索" onClick={() => setSearchOpen(false)}>
                <X size={16} aria-hidden="true" />
              </RaisedButton>
            </div>
            <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {hits.map((h) => (
                <RaisedButton
                  key={`${h.entityType}-${h.entityId}`}
                  style={{ justifyContent: 'space-between', width: '100%' }}
                  onClick={() => {
                    if (h.entityType === '文件') selectFile(h.entityId);
                    setRoute(h.route);
                    setSearchOpen(false);
                  }}
                >
                  <span style={{ fontWeight: 500 }}>{h.title}</span>
                  <span className="neu-pill">{h.entityType}</span>
                </RaisedButton>
              ))}
              {query.trim() && hits.length === 0 && (
                <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>未找到匹配结果</div>
              )}
            </div>
          </SoftCard>
        </div>
      )}

      {/* 2. Spacebar Quick Preview Drawer */}
      {previewFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="文件空格快览"
          data-testid="quick-preview-drawer"
          style={{
            position: 'fixed',
            top: 20,
            right: 20,
            bottom: 20,
            width: 'min(520px, 92vw)',
            zIndex: 45,
          }}
        >
          <SoftCard className="notion-popover" style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
                  {previewFile.displayAlias || previewFile.relPath}
                </h2>
                <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {previewFile.relPath} · {(previewFile.size / 1024).toFixed(1)} KB
                </div>
              </div>
              <RaisedButton aria-label="关闭快览" onClick={() => setPreviewFileId(null)}>
                <X size={16} aria-hidden="true" />
              </RaisedButton>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <LifecycleBadge lifecycle={previewFile.lifecycle} tampered={previewFile.frozenTampered} />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {previewData?.truncated && (
                  <span className="neu-pill" style={{ color: 'var(--color-warn-text)' }}>
                    已截断前 128KB
                  </span>
                )}
                <RaisedButton
                  onClick={() => {
                    navigator.clipboard?.writeText(previewFile.relPath).catch(() => {});
                    showToast(`已复制相对路径：${previewFile.relPath}`);
                  }}
                  style={{ padding: '6px 10px', fontSize: 12 }}
                >
                  <Copy size={13} aria-hidden="true" />
                  <span>复制路径</span>
                </RaisedButton>
              </div>
            </div>
            <div
              className="font-mono-tech"
              style={{
                flex: 1,
                overflow: 'auto',
                padding: 14,
                borderRadius: 4,
                background: 'var(--surface-paper)',
                border: '1px solid var(--color-hairline)',
                whiteSpace: 'pre-wrap',
                fontSize: 13,
              }}
            >
              {previewData?.content ?? '正在读取文件内容...'}
            </div>
          </SoftCard>
        </div>
      )}

      {/* 3. Pending Change Queue Drawer */}
      {changeQueueOpen && (
        <div
          role="region"
          aria-label="活文件待记变更队列"
          data-testid="change-queue-drawer"
          style={{ position: 'fixed', top: 72, right: 24, width: 'min(480px, 92vw)', zIndex: 42 }}
        >
          <SoftCard className="notion-popover" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <GitCommitHorizontal size={18} aria-hidden="true" />
                <span>活文件待记变更队列 ({pendingQueue.length})</span>
              </h2>
              <RaisedButton aria-label="关闭变更队列" onClick={() => setChangeQueueOpen(false)}>
                <X size={15} aria-hidden="true" />
              </RaisedButton>
            </div>
            {pendingQueue.length === 0 ? (
              <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>当前无待记变更，所有活文件已同步至 _bk。</div>
            ) : (
              pendingQueue.map((q) => (
                <div key={q.id} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="font-mono-tech" style={{ fontWeight: 600, fontSize: 13 }}>{q.relPath}</div>
                  <pre
                    className="font-mono-tech"
                    style={{
                      margin: 0,
                      padding: 10,
                      borderRadius: 4,
                      background: 'var(--surface-paper)',
                      border: '1px solid var(--color-hairline)',
                      fontSize: 12,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {q.diffPreview}
                  </pre>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <RecessedInput
                      aria-label={`为 ${q.relPath} 填写变更说明`}
                      placeholder="一句话记录本次更新了什么..."
                      value={summaries[q.id] ?? ''}
                      onChange={(e) => setSummaries((s) => ({ ...s, [q.id]: e.target.value }))}
                    />
                    <RaisedButton
                      variant="primary"
                      onClick={() => commitChangeItem(q.id, summaries[q.id] || '常规研发更新')}
                    >
                      提交 _bk
                    </RaisedButton>
                  </div>
                </div>
              ))
            )}
          </SoftCard>
        </div>
      )}

      {/* 4. Floating Bottom-Right Agent Control Dock (Ctrl+J) */}
      {!agentDockOpen ? (
        <RaisedButton
          variant="primary"
          aria-label="展开智能体控制小窗"
          data-testid="agent-dock-fab"
          className="notion-popover"
          onClick={() => setAgentDockOpen(true)}
          style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 40, borderRadius: 4, padding: '8px 14px' }}
        >
          <Bot size={16} aria-hidden="true" />
          <span>Agent 小窗</span>
        </RaisedButton>
      ) : (
        <aside
          aria-label="智能体控制小窗"
          data-testid="agent-dock-panel"
          style={{ position: 'fixed', right: 20, bottom: 20, width: 372, maxWidth: '92vw', zIndex: 44 }}
        >
          <SoftCard className="notion-popover" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <Bot size={18} style={{ color: 'var(--color-blurple)' }} aria-hidden="true" />
                <span>Agent 控制小窗</span>
              </div>
              <RaisedButton aria-label="收起 Agent 小窗" onClick={() => setAgentDockOpen(false)}>
                <X size={15} aria-hidden="true" />
              </RaisedButton>
            </div>

            {/* Context Capsules */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {activeProj && <span className="neu-pill">项目: {activeProj.code}</span>}
              {activeFile && <span className="neu-pill">节点: {activeFile.displayAlias || activeFile.relPath}</span>}
              {includeDiff && pendingQueue.length > 0 && (
                <button
                  type="button"
                  className="neu-pill"
                  style={{ border: 'none', cursor: 'pointer', color: 'var(--color-blurple-text)' }}
                  onClick={() => setIncludeDiff(false)}
                >
                  待记 Diff ({pendingQueue.length}) ×
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <RaisedButton
                variant="primary"
                data-testid="agent-summarize-btn"
                onClick={() => generateAgentProposal('summarize_change')}
              >
                <Sparkles size={14} aria-hidden="true" />
                <span>总结“更新了什么”</span>
              </RaisedButton>
              <RaisedButton onClick={() => generateAgentProposal('suggest_todo')}>拆分待办</RaisedButton>
            </div>

            {agentProposals.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                纯离线就绪：支持接入本机 Ollama / 授权 CLI Agent / 外部 MCP 客户端，所有写入经“预览→应用”确认且可撤销。
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {agentProposals.map((p) => (
                  <div
                    key={p.id}
                    data-testid="agent-proposal-card"
                    className="notion-callout"
                    style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    <strong style={{ fontSize: 13 }}>{p.title}</strong>
                    <div style={{ fontSize: 13 }}>{p.payload}</div>
                    <RaisedButton variant="primary" data-testid="agent-apply-btn" onClick={() => applyAgentProposal(p.id)}>
                      应用写入（可撤销）
                    </RaisedButton>
                  </div>
                ))}
              </div>
            )}
          </SoftCard>
        </aside>
      )}

      {/* 5. Keyboard Shortcuts Help (?) */}
      {shortcutHelpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="快捷键速查"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.28)', display: 'grid', placeItems: 'center', zIndex: 55 }}
          onClick={() => setShortcutHelpOpen(false)}
        >
          <SoftCard className="notion-popover" style={{ width: 'min(480px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>快捷键速查</h2>
              <RaisedButton onClick={() => setShortcutHelpOpen(false)}>关闭</RaisedButton>
            </div>
            <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 2 }}>
              <li><code>Alt+1 ~ Alt+8</code>：切换 8 大主导航</li>
              <li><code>Ctrl+B / Ctrl+\</code>：收起 / 展开侧边栏为窄边图标栏</li>
              <li><code>Ctrl+F / Ctrl+K</code>：全局穿透搜索</li>
              <li><code>Ctrl+J</code>：展开/收起浮动 Agent 小窗</li>
              <li><code>Space</code>：导图文件空格快览</li>
              <li><code>H</code> / <code>Ctrl+Z</code>：隐藏节点 / 撤销画布编辑</li>
              <li><code>Esc</code>：关闭当前弹窗或快览抽屉</li>
            </ul>
          </SoftCard>
        </div>
      )}

      {/* Accessible Live Toast */}
      <div aria-live="polite" style={{ position: 'fixed', left: '50%', bottom: 20, transform: 'translateX(-50%)', zIndex: 60 }}>
        {toastMessage && (
          <div className="notion-popover" style={{ padding: '8px 16px', fontSize: 13, fontWeight: 500 }}>
            {toastMessage}
          </div>
        )}
      </div>
    </>
  );
};
