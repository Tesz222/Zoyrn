import React, { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js';
import {
  Activity,
  BookMarked,
  FilePlus2,
  FolderCog,
  FolderInput,
  FolderSearch,
  Inbox,
  KeyRound,
  MessageSquare,
  Network,
  Paperclip,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sigma,
  Upload,
} from 'lucide-react';
import { useZoyrnStore } from '../../stores/useZoyrnStore';
import { RaisedButton, RecessedInput, SoftCard } from '../../components/Neumorphic';
import { escapeHtml, sanitizeRenderedHtml } from '../../lib/sanitize';
import { inferLibraryMetaFromFilename, isTauriRuntime } from '../../lib/ipc';
import { STANDARD_PROJECT_DIRS } from '../../lib/standardDirs';
import type { LibraryItemDTO } from '../../types/zoyrn';

function renderOfflineMarkdown(md: string): string {
  // Block math $$...$$ first, then inline $...$
  const withBlockMath = md.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr: string) => {
    try {
      return `<div style="margin:10px 0;overflow-x:auto">${katex.renderToString(expr.trim(), {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return expr;
    }
  });
  const withMath = withBlockMath.replace(/\$([^$\n]+)\$/g, (_, expr: string) => {
    try {
      return katex.renderToString(expr, { throwOnError: false });
    } catch {
      return expr;
    }
  });
  const renderer = new marked.Renderer();
  renderer.code = ({ text, lang }) => {
    if (lang === 'mermaid') {
      return `<pre class="neu-card font-mono-tech" style="padding:12px;font-size:12px;">[Mermaid Diagram]\n${escapeHtml(text)}</pre>`;
    }
    const highlighted =
      lang && hljs.getLanguage(lang)
        ? hljs.highlight(text, { language: lang }).value
        : hljs.highlightAuto(text).value;
    return `<pre class="font-mono-tech" style="padding:12px;border-radius:4px;background:var(--surface-paper);border:1px solid var(--color-hairline);overflow:auto"><code>${highlighted}</code></pre>`;
  };
  const rawHtml = marked.parse(withMath, { renderer, async: false }) as string;
  return sanitizeRenderedHtml(rawHtml);
}

const FORMULA_SNIPPETS: { label: string; snippet: string }[] = [
  { label: '行内公式', snippet: '$E = mc^2$' },
  { label: '块级公式', snippet: '\n$$\nH(s) = \\frac{1}{1 + sRC}\n$$\n' },
  { label: '分式', snippet: '$\\frac{V_{out}}{V_{in}}$' },
  { label: '积分/噪声', snippet: '$V_{n,\\mathrm{rms}} = \\sqrt{\\int_{f_1}^{f_2} S_v(f)\\,df}$' },
  { label: 'Verilog', snippet: '\n```verilog\nalways @(posedge clk) begin\n  q <= d;\nend\n```\n' },
  { label: 'SPICE', snippet: '\n```spice\nR1 in out 1k\nC1 out 0 100n\n.ac dec 20 10 10Meg\n```\n' },
  { label: 'Mermaid', snippet: '\n```mermaid\ngraph LR\n  Sensor --> Amp --> ADC --> FPGA\n```\n' },
];

export const KnowledgePage: React.FC = () => {
  const {
    knowledgeDocs,
    knowledgeDir,
    addKnowledgeDoc,
    updateKnowledgeDoc,
    snapshotKnowledgeDoc,
    restoreKnowledgeDoc,
    setKnowledgeDir,
    scanKnowledgeDirNow,
  } = useZoyrnStore();
  const [activeId, setActiveId] = useState(knowledgeDocs[0]?.id ?? '');
  const [snapName, setSnapName] = useState('');
  const [showCheatsheet, setShowCheatsheet] = useState(false);
  const [editingDir, setEditingDir] = useState(false);
  const [dirDraft, setDirDraft] = useState(knowledgeDir);
  const [migrateOnDirChange, setMigrateOnDirChange] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const doc = knowledgeDocs.find((d) => d.id === activeId) ?? knowledgeDocs[0];
  const html = useMemo(() => (doc ? renderOfflineMarkdown(doc.content) : ''), [doc]);

  const insertSnippet = (snippet: string) => {
    if (!doc) return;
    const el = editorRef.current;
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${doc.content.slice(0, start)}${snippet}${doc.content.slice(end)}`;
      updateKnowledgeDoc(doc.id, next);
    } else {
      updateKnowledgeDoc(doc.id, `${doc.content}${snippet}`);
    }
  };

  const handleImportMdFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    let lastId = activeId;
    for (const file of Array.from(fileList)) {
      const text = await file.text();
      const title = file.name.replace(/\.(md|markdown|txt)$/i, '');
      lastId = addKnowledgeDoc(title, text, `${knowledgeDir}/${file.name}`);
    }
    setActiveId(lastId);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Knowledge Directory & On-Demand Scan Strip (Zero Background Polling) */}
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <span style={{ fontWeight: 600, marginRight: 8 }}>知识库目录</span>
            <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
              {knowledgeDir}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <RaisedButton
              onClick={() => {
                setDirDraft(knowledgeDir);
                setEditingDir(!editingDir);
              }}
              data-testid="kb-change-dir-btn"
            >
              <FolderCog size={14} aria-hidden="true" />
              <span>更改目录</span>
            </RaisedButton>
            <RaisedButton onClick={() => scanKnowledgeDirNow()} data-testid="kb-scan-dir-btn">
              <FolderSearch size={14} aria-hidden="true" />
              <span>一键扫描目录</span>
            </RaisedButton>
            <RaisedButton onClick={() => fileInputRef.current?.click()} data-testid="kb-import-md-btn">
              <Upload size={14} aria-hidden="true" />
              <span>导入 .md</span>
            </RaisedButton>
            <RaisedButton
              variant="primary"
              onClick={() => {
                const id = addKnowledgeDoc(`工程笔记 ${knowledgeDocs.length + 1}`);
                setActiveId(id);
              }}
              data-testid="kb-new-doc-btn"
            >
              <FilePlus2 size={14} aria-hidden="true" />
              <span>新建文档</span>
            </RaisedButton>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                handleImportMdFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {editingDir && (
          <div className="notion-callout" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <RecessedInput
                aria-label="知识库新目录路径"
                data-testid="kb-dir-input"
                style={{ flex: 1, minWidth: 220 }}
                value={dirDraft}
                onChange={(e) => setDirDraft(e.target.value)}
                placeholder="输入新的知识库本地路径，如 D:\Notes\Knowledge"
              />
              <RaisedButton
                variant="primary"
                data-testid="kb-dir-apply-btn"
                onClick={async () => {
                  const res = await setKnowledgeDir(dirDraft, migrateOnDirChange);
                  if (res.ok) setEditingDir(false);
                }}
              >
                应用目录
              </RaisedButton>
              <RaisedButton onClick={() => setEditingDir(false)}>取消</RaisedButton>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={migrateOnDirChange}
                onChange={(e) => setMigrateOnDirChange(e.target.checked)}
              />
              <span>更改目录时自动迁移原目录中的 .md 文档并同步路径（不覆盖目标已有重名文件）</span>
            </label>
          </div>
        )}
      </SoftCard>

      <div className="knowledge-grid">
        <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <h2 style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 600 }}>知识库文档树 ({knowledgeDocs.length})</h2>
          {knowledgeDocs.map((d) => (
            <RaisedButton
              key={d.id}
              active={doc?.id === d.id}
              style={{ justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis' }}
              onClick={() => setActiveId(d.id)}
            >
              {d.title}
            </RaisedButton>
          ))}
        </SoftCard>

        <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto', minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{doc?.title || '未选择文档'}</h1>
            <RaisedButton
              active={showCheatsheet}
              onClick={() => setShowCheatsheet(!showCheatsheet)}
              data-testid="kb-cheatsheet-btn"
            >
              <BookMarked size={14} aria-hidden="true" />
              <span>Markdown & 公式速查手册</span>
            </RaisedButton>
          </div>

          {/* Quick Formula & Code Insert Toolbar */}
          {doc && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Sigma size={13} aria-hidden="true" />
                快捷插入：
              </span>
              {FORMULA_SNIPPETS.map((item) => (
                <RaisedButton
                  key={item.label}
                  onClick={() => insertSnippet(item.snippet)}
                  style={{ padding: '3px 8px', fontSize: 12 }}
                >
                  {item.label}
                </RaisedButton>
              ))}
            </div>
          )}

          {/* Collapsible Engineering Markdown & KaTeX Cheatsheet */}
          {showCheatsheet && (
            <div
              className="notion-callout"
              data-testid="kb-cheatsheet-panel"
              style={{ fontSize: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}
            >
              <div>
                <strong>KaTeX 数学公式（纯离线）</strong>
                <div className="font-mono-tech" style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                  行内：<code>$f_c = \frac&#123;1&#125;&#123;2\pi RC&#125;$</code><br />
                  块级：<code>$$\int_0^\infty e^&#123;-st&#125; f(t)\,dt$$</code><br />
                  希腊字母：<code>\alpha \beta \omega \Omega \mu \Delta</code>
                </div>
              </div>
              <div>
                <strong>工程代码块 & 图表</strong>
                <div className="font-mono-tech" style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                  RTL / 代码：<code>```verilog</code> / <code>```c</code> / <code>```python</code><br />
                  仿真网表：<code>```spice</code><br />
                  框图流程：<code>```mermaid</code>（<code>graph LR</code>）
                </div>
              </div>
            </div>
          )}

          {doc && (
            <>
              <textarea
                ref={editorRef}
                aria-label="Markdown 正文编辑"
                className="neu-textarea font-mono-tech"
                rows={8}
                value={doc.content}
                onChange={(e) => updateKnowledgeDoc(doc.id, e.target.value)}
              />
              <div
                aria-label="离线富文本预览"
                style={{ padding: 14, borderRadius: 4, background: 'var(--surface-paper)', border: '1px solid var(--color-hairline)' }}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </>
          )}
        </SoftCard>

        <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>版本快照与回滚</h2>
          {doc && (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                <RecessedInput
                  aria-label="快照名称"
                  placeholder="如 v2-实测后"
                  value={snapName}
                  onChange={(e) => setSnapName(e.target.value)}
                />
                <RaisedButton
                  variant="primary"
                  onClick={() => {
                    snapshotKnowledgeDoc(doc.id, snapName);
                    setSnapName('');
                  }}
                >
                  快照
                </RaisedButton>
              </div>
              {doc.snapshots.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>暂无快照，点击上方保存当前版本。</div>
              ) : (
                doc.snapshots.map((s) => (
                  <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 13 }}>{s.name}</span>
                    <RaisedButton onClick={() => restoreKnowledgeDoc(doc.id, s.id)}>回滚</RaisedButton>
                  </div>
                ))
              )}
            </>
          )}
        </SoftCard>
      </div>
    </div>
  );
};

export const LibraryPage: React.FC = () => {
  const { libraryItems, libraryDir, addLibraryItem, setLibraryDir, scanLibraryDirNow } = useZoyrnStore();
  const [category, setCategory] = useState<string>('all');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingDir, setEditingDir] = useState(false);
  const [dirDraft, setDirDraft] = useState(libraryDir);
  const [migrateOnDirChange, setMigrateOnDirChange] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = libraryItems.filter((l) => category === 'all' || l.category === category);
  const categories: [string, string][] = [
    ['all', '全部'],
    ['component_datasheet', '芯片/元器件手册'],
    ['standard_spec', '行业标准'],
    ['research_paper', '科研文献'],
    ['internal_guideline', '内部规范'],
    ['tool_api_doc', '工具/API'],
  ];

  const handleImportLocalFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setFormError(null);
    for (const file of Array.from(fileList)) {
      const meta = inferLibraryMetaFromFilename(file.name);
      addLibraryItem({
        category: category === 'all' ? meta.category : (category as LibraryItemDTO['category']),
        code: meta.code,
        title: meta.title,
        vendorOrSource: `本地导入 (${(file.size / 1024).toFixed(1)} KB)`,
        status: 'active',
        tags: meta.tags,
        filePath: `${libraryDir}/${file.name}`,
        note: '',
      });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1080 }}>
      {/* Library Directory + Manual On-Demand Scan + Direct Local File Import */}
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>通用工程参考资料库</h1>
            <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              默认目录：{libraryDir}（按需点击扫描，零后台常驻开销）
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <RaisedButton
              onClick={() => {
                setDirDraft(libraryDir);
                setEditingDir(!editingDir);
              }}
              data-testid="lib-change-dir-btn"
            >
              <FolderCog size={14} aria-hidden="true" />
              <span>更改目录</span>
            </RaisedButton>
            <RaisedButton onClick={() => scanLibraryDirNow()} data-testid="lib-scan-dir-btn">
              <FolderSearch size={14} aria-hidden="true" />
              <span>一键扫描目录</span>
            </RaisedButton>
            <RaisedButton variant="primary" onClick={() => fileInputRef.current?.click()} data-testid="lib-import-file-btn">
              <Upload size={14} aria-hidden="true" />
              <span>导入本地文件</span>
            </RaisedButton>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.md,.txt,.doc,.docx,.csv,.xlsx,.png,.jpg,.jpeg"
              style={{ display: 'none' }}
              onChange={(e) => {
                handleImportLocalFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {editingDir && (
          <div className="notion-callout" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <RecessedInput
                aria-label="资料库新目录路径"
                data-testid="lib-dir-input"
                style={{ flex: 1, minWidth: 220 }}
                value={dirDraft}
                onChange={(e) => setDirDraft(e.target.value)}
                placeholder="输入新的资料库本地路径，如 D:\Datasheets"
              />
              <RaisedButton
                variant="primary"
                data-testid="lib-dir-apply-btn"
                onClick={async () => {
                  const res = await setLibraryDir(dirDraft, migrateOnDirChange);
                  if (res.ok) setEditingDir(false);
                }}
              >
                应用目录
              </RaisedButton>
              <RaisedButton onClick={() => setEditingDir(false)}>取消</RaisedButton>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={migrateOnDirChange}
                onChange={(e) => setMigrateOnDirChange(e.target.checked)}
              />
              <span>更改目录时自动迁移已有资料文件并同步数据库路径（不覆盖重名文件）</span>
            </label>
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {categories.map(([k, label]) => (
            <RaisedButton key={k} active={category === k} onClick={() => setCategory(k)}>
              {label}
            </RaisedButton>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) {
              setFormError('请输入资料标题，或直接点击上方「导入本地文件 / 一键扫描目录」自动提取信息');
              return;
            }
            setFormError(null);
            const inferred = inferLibraryMetaFromFilename(title.trim());
            const parsedTags = tagsRaw
              .split(/[,，\s]+/)
              .map((t) => t.trim())
              .filter(Boolean);
            addLibraryItem({
              category: (category === 'all' ? inferred.category : category) as LibraryItemDTO['category'],
              code: code.trim() || inferred.code,
              title: title.trim(),
              vendorOrSource: '手动录入',
              status: 'active',
              tags: parsedTags.length > 0 ? parsedTags : inferred.tags,
              note: '',
            });
            setCode('');
            setTitle('');
            setTagsRaw('');
          }}
          className="responsive-form-grid"
        >
          <RecessedInput aria-label="资料编号或料号" placeholder="MPN / 标准号（留空自动提取）" value={code} onChange={(e) => setCode(e.target.value)} />
          <RecessedInput
            aria-label="资料标题"
            data-testid="lib-title-input"
            placeholder="输入手册、标准或文献名称（必填）..."
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (formError) setFormError(null);
            }}
          />
          <RecessedInput aria-label="资料标签" placeholder="标签（逗号分隔，留空自动提取）" value={tagsRaw} onChange={(e) => setTagsRaw(e.target.value)} />
          <RaisedButton type="submit" variant="primary" data-testid="lib-submit-btn">
            <Plus size={15} aria-hidden="true" />
            <span>录入资料</span>
          </RaisedButton>
        </form>

        {formError && (
          <div role="alert" data-testid="lib-form-error" style={{ fontSize: 13, color: 'var(--color-coral-text)', fontWeight: 500 }}>
            {formError}
          </div>
        )}
      </SoftCard>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
        {filtered.map((item) => (
          <SoftCard key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="neu-pill font-mono-tech" style={{ color: 'var(--color-blurple-text)' }}>
                {item.code}
              </span>
              <span className="neu-pill" style={{ color: item.status === 'eol' ? 'var(--color-coral-text)' : 'var(--color-mint-text)' }}>
                {item.status}
              </span>
            </div>
            <strong style={{ fontWeight: 600 }}>{item.title}</strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{item.vendorOrSource}</div>
            {item.tags.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {item.tags.map((t) => (
                  <span key={t} className="neu-pill">
                    {t}
                  </span>
                ))}
              </div>
            )}
            {item.filePath && (
              <div className="font-mono-tech" style={{ fontSize: 11, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                {item.filePath}
              </div>
            )}
          </SoftCard>
        ))}
      </div>
    </div>
  );
};

export const ContactsPage: React.FC = () => {
  const {
    contacts,
    selectedContactId,
    localNics,
    lanHosts,
    lanScanning,
    lanError,
    autoImportLanHosts,
    allowCustomIntranet,
    lanMessages,
    lanMessengerStatus,
    hostDiagResult,
    hostDiagLoading,
    projects,
    selectedProjectId,
    files,
    addContact,
    selectContact,
    detectLocalNics,
    setAutoImportLanHosts,
    setAllowCustomIntranet,
    runLanScan,
    bindLanHostToContact,
    diagnoseLanHost,
    refreshLanMessages,
    sendLanTextMessage,
    sendLanFileMessage,
    placeLanFileToProject,
    saveLanFileToDesk,
  } = useZoyrnStore();

  const [tab, setTab] = useState<'directory' | 'lan' | 'tools'>('directory');
  const [cidr, setCidr] = useState('192.168.1.0/24');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [role, setRole] = useState('');
  const [lanIpDraft, setLanIpDraft] = useState('');

  // IPOP LAN chat & file transfer state
  const [chatText, setChatText] = useState('');
  const [useIpmsgUdp, setUseIpmsgUdp] = useState(false);
  const [customPeerIp, setCustomPeerIp] = useState('');
  const [selectedProjFileId, setSelectedProjFileId] = useState('');
  const [placeDirByMsg, setPlaceDirByMsg] = useState<Record<string, string>>({});
  const [diagIp, setDiagIp] = useState('129.168.10.24');
  const [diagPortsRaw, setDiagPortsRaw] = useState('22,80,443,445,3389,8080,37310');
  const lanFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void detectLocalNics();
    void refreshLanMessages();
    if (!isTauriRuntime()) return;
    const timer = window.setInterval(() => {
      void refreshLanMessages();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [detectLocalNics, refreshLanMessages]);

  const activeContact =
    contacts.find((c) => c.id === selectedContactId) ?? contacts[0] ?? null;
  const activePeerIp = activeContact?.lanIp || customPeerIp.trim();
  const activePeerName = activeContact?.name || activePeerIp || '未选择对象';

  const activeProject =
    projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null;
  const activeProjectFiles = useMemo(
    () => files.filter((f) => f.projectId === activeProject?.id && !f.isDir && !f.hidden),
    [files, activeProject?.id]
  );

  const peerMessages = useMemo(() => {
    if (!activePeerIp) return lanMessages;
    return lanMessages.filter((m) => m.peerIp === activePeerIp);
  }, [lanMessages, activePeerIp]);

  const jumpToChatWithHost = (ip: string, label?: string) => {
    const existing = contacts.find((c) => c.lanIp === ip);
    if (existing) {
      selectContact(existing.id);
    } else {
      addContact({
        orgName: '内网发现主机',
        orgKind: 'internal',
        name: label || ip,
        role: 'LAN 协作主机',
        phone: '',
        email: '',
        lanIp: ip,
      });
    }
    setCustomPeerIp(ip);
    setTab('directory');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1120, paddingBottom: 68 }}>
      <SoftCard style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>通讯录与 IPOP 内网协作台</h1>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            零服务器局域网发消息/传文件（支持 129.168.x.x 等企业非标内网段）· 收到文件一键归位至项目 01~07 标准目录
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="tablist" aria-label="通讯录视图切换">
          <RaisedButton
            role="tab"
            aria-selected={tab === 'directory'}
            active={tab === 'directory'}
            onClick={() => setTab('directory')}
            data-testid="contacts-tab-directory"
          >
            <MessageSquare size={15} aria-hidden="true" />
            <span>通讯录与内网消息 ({contacts.length})</span>
          </RaisedButton>
          <RaisedButton
            role="tab"
            aria-selected={tab === 'lan'}
            active={tab === 'lan'}
            onClick={() => setTab('lan')}
            data-testid="contacts-tab-lan"
          >
            <Radar size={15} aria-hidden="true" />
            <span>内网检索 (IPOP 扫描)</span>
          </RaisedButton>
          <RaisedButton
            role="tab"
            aria-selected={tab === 'tools'}
            active={tab === 'tools'}
            onClick={() => setTab('tools')}
            data-testid="contacts-tab-tools"
          >
            <Activity size={15} aria-hidden="true" />
            <span>IPOP 网络工具</span>
          </RaisedButton>
        </div>
      </SoftCard>

      {tab === 'directory' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(270px, 340px) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
          {/* Left: Contact Directory + Quick Add */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <SoftCard style={{ padding: 14 }}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  addContact({
                    orgName: orgName.trim() || '内部团队',
                    orgKind: 'internal',
                    name: name.trim(),
                    role: role.trim() || '研发工程师',
                    phone: '',
                    email: '',
                    lanIp: lanIpDraft.trim() || undefined,
                  });
                  setName('');
                  setOrgName('');
                  setRole('');
                  setLanIpDraft('');
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div style={{ fontSize: 13, fontWeight: 600 }}>新增联系人 / 内网工位</div>
                <RecessedInput aria-label="联系人姓名" placeholder="姓名或工位名（必填）" value={name} onChange={(e) => setName(e.target.value)} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <RecessedInput aria-label="所属单位" placeholder="单位/组别" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                  <RecessedInput aria-label="角色岗位" placeholder="角色（如 FAE）" value={role} onChange={(e) => setRole(e.target.value)} />
                </div>
                <RecessedInput
                  aria-label="联系人内网IP"
                  className="font-mono-tech"
                  placeholder="内网 IP（如 129.168.10.24，可选）"
                  value={lanIpDraft}
                  onChange={(e) => setLanIpDraft(e.target.value)}
                />
                <RaisedButton type="submit" variant="primary" style={{ justifyContent: 'center' }}>
                  <Plus size={14} aria-hidden="true" />
                  <span>添加并开始协作</span>
                </RaisedButton>
              </form>
            </SoftCard>

            <SoftCard style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', padding: '2px 6px 6px' }}>
                点击联系人发消息 / 直传文件
              </div>
              {contacts.map((c) => {
                const active = activeContact?.id === c.id;
                const msgCount = c.lanIp ? lanMessages.filter((m) => m.peerIp === c.lanIp).length : 0;
                return (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`contact-item-${c.id}`}
                    onClick={() => {
                      selectContact(c.id);
                      if (c.lanIp) setCustomPeerIp(c.lanIp);
                    }}
                    className="notion-block-row"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'stretch',
                      gap: 4,
                      textAlign: 'left',
                      cursor: 'pointer',
                      border: active ? '1px solid var(--color-link-blue)' : '1px solid transparent',
                      background: active ? 'var(--surface-hover)' : 'transparent',
                      padding: '8px 10px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 14, fontWeight: 600 }}>{c.name}</strong>
                      <span className="neu-pill">{c.orgName}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{c.role}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      {c.lanIp ? (
                        <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--color-mint-text)' }}>
                          LAN {c.lanIp}
                        </span>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>未绑定内网 IP</span>
                      )}
                      {msgCount > 0 && (
                        <span className="neu-pill tabular-nums" style={{ fontSize: 11 }}>
                          {msgCount} 条记录
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </SoftCard>
          </div>

          {/* Right: IPOP LAN Direct Chat & File Transfer Workbench */}
          <SoftCard
            data-testid="lan-chat-panel"
            style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 520 }}
          >
            {/* Chat Peer Header */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
                paddingBottom: 10,
                borderBottom: '1px solid var(--color-hairline)',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 16, fontWeight: 600 }}>{activePeerName}</strong>
                  <span className="neu-pill font-mono-tech" style={{ color: 'var(--color-mint-text)' }}>
                    本机监听 TCP :{lanMessengerStatus.port}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  直连目标 IP：
                  {activeContact?.lanIp ? (
                    <span className="font-mono-tech">{activeContact.lanIp}</span>
                  ) : (
                    <input
                      aria-label="临时指定目标内网IP"
                      className="font-mono-tech"
                      style={{
                        border: 'none',
                        borderBottom: '1px solid var(--color-hairline)',
                        background: 'transparent',
                        color: 'var(--text-primary)',
                        fontSize: 12,
                        width: 140,
                        marginLeft: 4,
                      }}
                      placeholder="如 129.168.10.24"
                      value={customPeerIp}
                      onChange={(e) => setCustomPeerIp(e.target.value)}
                    />
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <RaisedButton
                  onClick={() => void refreshLanMessages()}
                  style={{ padding: '5px 10px', fontSize: 12 }}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  <span>刷新接收</span>
                </RaisedButton>
                {activePeerIp && (
                  <RaisedButton
                    onClick={() => {
                      setDiagIp(activePeerIp);
                      setTab('tools');
                      void diagnoseLanHost(activePeerIp, [22, 80, 443, 445, 3389, 8080, 37310]);
                    }}
                    style={{ padding: '5px 10px', fontSize: 12 }}
                  >
                    <Activity size={13} aria-hidden="true" />
                    <span>Ping / 端口检测</span>
                  </RaisedButton>
                )}
              </div>
            </div>

            {/* Message & File Transfer Stream */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                maxHeight: 360,
                overflowY: 'auto',
                paddingRight: 4,
              }}
            >
              {peerMessages.length === 0 ? (
                <div className="notion-callout" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  暂无与该对象的内网通信记录。在下方输入消息或直接挑选项目文件，即可在企业内网（含 129.168.x.x）零服务器直传。
                </div>
              ) : (
                peerMessages.map((m) => {
                  const isOut = m.direction === 'outgoing';
                  const chosenDir = placeDirByMsg[m.id] || '05_Test_Verify';
                  return (
                    <div
                      key={m.id}
                      data-testid={`lan-msg-${m.id}`}
                      style={{
                        alignSelf: isOut ? 'flex-end' : 'flex-start',
                        maxWidth: '88%',
                        padding: '10px 12px',
                        borderRadius: 4,
                        border: '1px solid var(--color-hairline)',
                        background: isOut ? 'var(--surface-hover)' : 'var(--surface-paper)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--text-secondary)' }}>
                        <span>
                          {isOut ? '我 → ' : `${m.peerName} (${m.peerIp})`}
                          {isOut ? `${m.peerName} (${m.peerIp})` : ''}
                        </span>
                        <span className="font-mono-tech">
                          {m.protocol === 'ipmsg_udp' ? 'IPOP/UDP:2425' : 'Zoyrn/TCP'}
                        </span>
                      </div>

                      {m.kind === 'text' ? (
                        <div style={{ fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.body}</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Paperclip size={14} style={{ color: 'var(--color-blurple-text)' }} aria-hidden="true" />
                            <strong className="font-mono-tech" style={{ fontSize: 13 }}>
                              {m.fileName}
                            </strong>
                            {typeof m.fileSize === 'number' && (
                              <span className="neu-pill tabular-nums">
                                {(m.fileSize / 1024).toFixed(1)} KB
                              </span>
                            )}
                            {m.sha256Verified && (
                              <span className="neu-pill" style={{ color: 'var(--color-mint-text)' }}>
                                SHA-256 校验通过
                              </span>
                            )}
                          </div>
                          {m.body && (
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{m.body}</div>
                          )}

                          {/* Received file -> 1-click Tidy-Up into Zoyrn Desk or Project 01~07 Standard Skeleton */}
                          {!isOut && (
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: 6,
                                alignItems: 'center',
                                paddingTop: 6,
                                borderTop: '1px solid var(--color-hairline)',
                              }}
                            >
                              {m.placedTarget ? (
                                <span
                                  className="neu-pill"
                                  data-testid={`lan-file-placed-${m.id}`}
                                  style={{ color: 'var(--color-mint-text)' }}
                                >
                                  已规范归位：{m.placedTarget}
                                </span>
                              ) : (
                                <>
                                  <RaisedButton
                                    data-testid={`lan-file-to-desk-${m.id}`}
                                    onClick={() => saveLanFileToDesk(m.id)}
                                    style={{ padding: '4px 8px', fontSize: 12 }}
                                  >
                                    <Inbox size={13} aria-hidden="true" />
                                    <span>存入案头收件箱</span>
                                  </RaisedButton>
                                  <select
                                    aria-label="选择归位标准目录"
                                    data-testid={`lan-file-std-dir-${m.id}`}
                                    className="neu-select"
                                    style={{ width: 175, padding: '4px 8px', fontSize: 12 }}
                                    value={chosenDir}
                                    onChange={(e) =>
                                      setPlaceDirByMsg((prev) => ({ ...prev, [m.id]: e.target.value }))
                                    }
                                  >
                                    {STANDARD_PROJECT_DIRS.map((d) => (
                                      <option key={d.dirName} value={d.dirName}>
                                        {d.dirName} ({d.label})
                                      </option>
                                    ))}
                                  </select>
                                  {activeProject && (
                                    <RaisedButton
                                      variant="primary"
                                      data-testid={`lan-file-to-proj-${m.id}`}
                                      onClick={() =>
                                        void placeLanFileToProject(m.id, activeProject.id, chosenDir)
                                      }
                                      style={{ padding: '4px 8px', fontSize: 12 }}
                                    >
                                      <FolderInput size={13} aria-hidden="true" />
                                      <span>归位到 {activeProject.code}</span>
                                    </RaisedButton>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Composer: Text + Direct Project File / Local File Transfer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid var(--color-hairline)' }}>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!chatText.trim()) return;
                  const res = await sendLanTextMessage(activePeerIp, activePeerName, chatText, useIpmsgUdp);
                  if (res.ok) setChatText('');
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <RecessedInput
                  aria-label="输入内网消息"
                  data-testid="lan-chat-input"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={
                    activePeerIp
                      ? `给 ${activePeerName} (${activePeerIp}) 发内网消息...`
                      : '请先选择已绑定 IP 的联系人或上方输入目标 IP'
                  }
                />
                <RaisedButton
                  type="submit"
                  variant="primary"
                  data-testid="lan-chat-send-btn"
                  disabled={!activePeerIp}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  <Send size={14} aria-hidden="true" />
                  <span>发送消息</span>
                </RaisedButton>
              </form>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    data-testid="lan-ipmsg-udp-toggle"
                    checked={useIpmsgUdp}
                    onChange={(e) => setUseIpmsgUdp(e.target.checked)}
                  />
                  <span>兼容飞鸽/IPOP (UDP 2425)</span>
                </label>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
                  <select
                    aria-label="选择当前项目文件直传"
                    data-testid="lan-send-project-file-select"
                    className="neu-select"
                    style={{ width: 220, padding: '5px 8px', fontSize: 12 }}
                    value={selectedProjFileId}
                    onChange={(e) => setSelectedProjFileId(e.target.value)}
                  >
                    <option value="">选择当前项目文件直传...</option>
                    {activeProjectFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.relPath}
                      </option>
                    ))}
                  </select>
                  <RaisedButton
                    data-testid="lan-send-project-file-btn"
                    disabled={!activePeerIp || !selectedProjFileId}
                    onClick={async () => {
                      const f = activeProjectFiles.find((x) => x.id === selectedProjFileId);
                      if (!f || !activeProject) return;
                      const root =
                        activeProject.rootDir || `E:/Work/${activeProject.name}`;
                      const fullPath = `${root}/${f.relPath}`;
                      const fileName = f.relPath.split('/').pop() || f.relPath;
                      await sendLanFileMessage(
                        activePeerIp,
                        activePeerName,
                        fullPath,
                        fileName,
                        f.size || 2048,
                        `来自项目 ${activeProject.code} (${f.relPath})`
                      );
                      setSelectedProjFileId('');
                    }}
                    style={{ padding: '5px 10px', fontSize: 12 }}
                  >
                    <Paperclip size={13} aria-hidden="true" />
                    <span>直传项目文件</span>
                  </RaisedButton>

                  <input
                    ref={lanFileInputRef}
                    type="file"
                    aria-label="选择本地文件发送"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file || !activePeerIp) return;
                      const fWithPath = file as File & { path?: string };
                      await sendLanFileMessage(
                        activePeerIp,
                        activePeerName,
                        fWithPath.path || file.name,
                        file.name,
                        file.size,
                        '本地文件局域网直传'
                      );
                      e.target.value = '';
                    }}
                  />
                  <RaisedButton
                    disabled={!activePeerIp}
                    onClick={() => lanFileInputRef.current?.click()}
                    style={{ padding: '5px 10px', fontSize: 12 }}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>选本地文件发送</span>
                  </RaisedButton>
                </div>
              </div>
            </div>
          </SoftCard>
        </div>
      )}

      {tab === 'lan' && (
        <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Auto-detected Local NIC Subnets (including 129.168.x.x) */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }} data-testid="lan-nic-chips">
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Network size={14} aria-hidden="true" />
              <span>本机网卡网段（点击一键填入）：</span>
            </span>
            {localNics.map((nic) => (
              <RaisedButton
                key={`${nic.ip}-${nic.cidr}`}
                data-testid={`nic-chip-${nic.cidr}`}
                onClick={() => setCidr(nic.cidr)}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                <span className="font-mono-tech">{nic.cidr}</span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>({nic.name})</span>
              </RaisedButton>
            ))}
            <RaisedButton
              onClick={() => void detectLocalNics()}
              style={{ padding: '4px 8px', fontSize: 12 }}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>刷新网卡</span>
            </RaisedButton>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <RecessedInput
              aria-label="私有或企业内网 CIDR 网段"
              data-testid="lan-cidr-input"
              className="font-mono-tech"
              style={{ flex: 1, minWidth: 220 }}
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              placeholder="输入内网段，如 192.168.1.0/24 或 129.168.10.0/24"
            />
            <RaisedButton
              variant="primary"
              disabled={lanScanning}
              data-testid="lan-scan-start-btn"
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => runLanScan(cidr, [22, 80, 443, 445, 3389, 8080, 37310])}
            >
              <Radar size={15} aria-hidden="true" />
              <span>{lanScanning ? '检索中...' : '开始内网检索'}</span>
            </RaisedButton>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                data-testid="lan-allow-custom-toggle"
                checked={allowCustomIntranet}
                onChange={(e) => setAllowCustomIntranet(e.target.checked)}
              />
              <span>允许企业自定义非标内网段（如 129.168.x.x/24，仍限制单次 ≤1022 主机）</span>
            </label>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                data-testid="lan-auto-import-toggle"
                checked={autoImportLanHosts}
                onChange={(e) => setAutoImportLanHosts(e.target.checked)}
              />
              <span>检索后自动去重同步至通讯录</span>
            </label>
          </div>

          {lanError && (
            <div role="alert" data-testid="lan-scan-error" className="neu-pill" style={{ color: 'var(--color-coral-text)', padding: '8px 14px' }}>
              {lanError}
            </div>
          )}

          <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {lanHosts.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                自动放行 RFC 1918（10/8、172.16/12、192.168/16）、100.64/10、169.254/16 及本机网卡所在网段；如需扫描其他企业隔离网段（如 129.168.x.x/24）请勾选上方「允许企业自定义非标内网段」。
              </p>
            ) : (
              lanHosts.map((h) => {
                const alreadySynced = contacts.some((c) => c.lanIp === h.ip);
                return (
                  <div
                    key={h.ip}
                    data-testid={`lan-host-${h.ip}`}
                    className="lan-host-row"
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', alignItems: 'center', flex: 1, minWidth: 220 }}>
                      <span className="font-mono-tech" style={{ fontWeight: 600 }}>{h.ip}</span>
                      <span className="font-mono-tech" style={{ fontSize: 12 }}>{h.hostname || '—'}</span>
                      <span className="font-mono-tech" style={{ fontSize: 12 }}>{h.mac || '跨网段/未知'}</span>
                      <span style={{ fontSize: 12 }}>{h.vendor || '未知厂商'}</span>
                      <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        端口: {(h.openPorts ?? []).join(', ') || 'ARP在线'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {alreadySynced ? (
                        <span className="neu-pill" style={{ color: 'var(--color-mint-text)' }}>
                          已同步至通讯录
                        </span>
                      ) : (
                        <RaisedButton onClick={() => bindLanHostToContact(h)}>录入通讯录</RaisedButton>
                      )}
                      <RaisedButton
                        variant="primary"
                        onClick={() => jumpToChatWithHost(h.ip, h.hostname)}
                        style={{ padding: '5px 10px', fontSize: 12 }}
                      >
                        <MessageSquare size={13} aria-hidden="true" />
                        <span>发消息/传文件</span>
                      </RaisedButton>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </SoftCard>
      )}

      {tab === 'tools' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Local NIC Inspector */}
          <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Network size={16} style={{ color: 'var(--color-blurple-text)' }} aria-hidden="true" />
                <span>本机网卡 IP / 子网 / MAC 一览（IPOP 网卡视角）</span>
              </h2>
              <RaisedButton onClick={() => void detectLocalNics()}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>重新检测网卡</span>
              </RaisedButton>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {localNics.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>未检测到活跃 IPv4 网卡。</div>
              ) : (
                localNics.map((nic) => (
                  <div key={`${nic.name}-${nic.ip}`} className="lan-host-row">
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', flex: 1, minWidth: 240 }}>
                      <strong style={{ fontSize: 13 }}>{nic.name}</strong>
                      <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--color-blurple-text)' }}>
                        IP: {nic.ip}
                      </span>
                      <span className="font-mono-tech" style={{ fontSize: 12 }}>掩码: {nic.mask}</span>
                      <span className="font-mono-tech" style={{ fontSize: 12 }}>MAC: {nic.mac || '—'}</span>
                      <span className="font-mono-tech" style={{ fontSize: 12 }}>网关: {nic.gateway || '—'}</span>
                    </div>
                    <RaisedButton
                      onClick={() => {
                        setCidr(nic.cidr);
                        setTab('lan');
                      }}
                      style={{ padding: '5px 10px', fontSize: 12 }}
                    >
                      去扫描 {nic.cidr}
                    </RaisedButton>
                  </div>
                ))
              )}
            </div>
          </SoftCard>

          {/* Single-Host Ping & TCP Port Probe */}
          <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={16} style={{ color: 'var(--color-mint-text)' }} aria-hidden="true" />
              <span>单目标 Ping & TCP 端口连通性快测（开发板 / 示波器 / 同事主机）</span>
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsedPorts = diagPortsRaw
                  .split(/[,，\s]+/)
                  .map((p) => Number(p.trim()))
                  .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535);
                void diagnoseLanHost(diagIp, parsedPorts);
              }}
              className="responsive-form-grid"
            >
              <RecessedInput
                aria-label="目标主机IP"
                data-testid="ipop-diag-ip-input"
                className="font-mono-tech"
                value={diagIp}
                onChange={(e) => setDiagIp(e.target.value)}
                placeholder="目标 IP，如 129.168.10.24"
              />
              <RecessedInput
                aria-label="探测TCP端口列表"
                data-testid="ipop-diag-ports-input"
                className="font-mono-tech"
                value={diagPortsRaw}
                onChange={(e) => setDiagPortsRaw(e.target.value)}
                placeholder="端口逗号分隔，如 22,80,5025,37310"
              />
              <RaisedButton
                type="submit"
                variant="primary"
                disabled={hostDiagLoading}
                data-testid="ipop-diag-run-btn"
              >
                <Activity size={14} aria-hidden="true" />
                <span>{hostDiagLoading ? '探测中...' : '开始连通性快测'}</span>
              </RaisedButton>
            </form>

            {hostDiagResult && (
              <div
                data-testid="ipop-diag-result"
                className="notion-callout"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  borderLeft: `3px solid ${hostDiagResult.reachable ? 'var(--color-mint)' : 'var(--color-coral)'}`,
                }}
              >
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong className="font-mono-tech">{hostDiagResult.ip}</strong>
                  <span
                    className="neu-pill"
                    style={{
                      color: hostDiagResult.reachable ? 'var(--color-mint-text)' : 'var(--color-coral-text)',
                    }}
                  >
                    {hostDiagResult.reachable ? '在线可达' : '不可达'}
                  </span>
                  {hostDiagResult.vendor && <span className="neu-pill">{hostDiagResult.vendor}</span>}
                </div>
                <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {hostDiagResult.rawSummary}
                </div>
              </div>
            )}
          </SoftCard>
        </div>
      )}
    </div>
  );
};

export const AgentPage: React.FC = () => {
  const { mcpConfig, mcpAudits, setMcpMode, rotateMcpToken, undoMcpAudit, setAgentDockOpen } = useZoyrnStore();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>智能体与本地 MCP 控制中心</h1>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              仅监听 127.0.0.1:{mcpConfig.port} · Bearer 鉴权 · 兼容 Claude Code / Codex / Cursor / OpenCode / 本地 Ollama
            </div>
          </div>
          <RaisedButton variant="primary" onClick={() => setAgentDockOpen(true)}>
            打开浮动控制小窗 (Ctrl+J)
          </RaisedButton>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 500 }}>MCP 权限模式：</span>
          {(['off', 'read', 'write'] as const).map((m) => (
            <RaisedButton key={m} active={mcpConfig.mode === m} onClick={() => setMcpMode(m)} data-testid={`mcp-mode-${m}`}>
              {m === 'off' ? '关闭 (off)' : m === 'read' ? '只读 (read)' : '可读写 (write)'}
            </RaisedButton>
          ))}
          <RaisedButton onClick={rotateMcpToken} style={{ marginLeft: 'auto' }}>
            <KeyRound size={15} aria-hidden="true" />
            <span>轮换 Token ({mcpConfig.token.slice(0, 8)}…)</span>
          </RaisedButton>
        </div>
      </SoftCard>

      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={18} style={{ color: 'var(--color-mint-text)' }} aria-hidden="true" />
          <span>MCP / Agent 写操作审计与单步撤销</span>
        </h2>
        {mcpAudits.map((a) => (
          <div
            key={a.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              padding: '8px 12px',
              borderRadius: 4,
              border: '1px solid var(--color-hairline)',
              background: 'var(--surface-paper)',
            }}
          >
            <span className="neu-pill font-mono-tech">{a.toolName}</span>
            <span style={{ flex: 1, fontSize: 13 }}>{a.summary}</span>
            <span className="neu-pill" style={{ color: a.status === 'undone' ? 'var(--text-secondary)' : 'var(--color-mint-text)' }}>
              {a.status === 'undone' ? '已撤销' : '已生效'}
            </span>
            {a.status === 'applied' && (
              <RaisedButton variant="danger" data-testid={`undo-audit-${a.id}`} onClick={() => undoMcpAudit(a.id)}>
                <RotateCcw size={14} aria-hidden="true" />
                <span>撤销</span>
              </RaisedButton>
            )}
          </div>
        ))}
      </SoftCard>
    </div>
  );
};
