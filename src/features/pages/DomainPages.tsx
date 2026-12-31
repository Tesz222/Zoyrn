import React, { useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js';
import {
  BookMarked,
  FilePlus2,
  FolderCog,
  FolderSearch,
  KeyRound,
  Plus,
  Radar,
  RotateCcw,
  ShieldCheck,
  Sigma,
  Upload,
} from 'lucide-react';
import { useSloganStore } from '../../stores/useSloganStore';
import { RaisedButton, RecessedInput, SoftCard } from '../../components/Neumorphic';
import { escapeHtml, sanitizeRenderedHtml } from '../../lib/sanitize';
import { inferLibraryMetaFromFilename } from '../../lib/ipc';
import type { LibraryItemDTO } from '../../types/slogan';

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
  } = useSloganStore();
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
  const { libraryItems, libraryDir, addLibraryItem, setLibraryDir, scanLibraryDirNow } = useSloganStore();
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
    lanHosts,
    lanScanning,
    lanError,
    autoImportLanHosts,
    addContact,
    setAutoImportLanHosts,
    runLanScan,
    bindLanHostToContact,
  } = useSloganStore();
  const [tab, setTab] = useState<'directory' | 'lan'>('directory');
  const [cidr, setCidr] = useState('192.168.1.0/24');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [role, setRole] = useState('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>通讯录与内网检索</h1>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            研发协作通讯录 + 参照 IPOP 思路的私有内网主机/MAC/端口检索（支持检索后自动去重入库）
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }} role="tablist" aria-label="通讯录视图切换">
          <RaisedButton
            role="tab"
            aria-selected={tab === 'directory'}
            active={tab === 'directory'}
            onClick={() => setTab('directory')}
            data-testid="contacts-tab-directory"
          >
            研发通讯录 ({contacts.length})
          </RaisedButton>
          <RaisedButton
            role="tab"
            aria-selected={tab === 'lan'}
            active={tab === 'lan'}
            onClick={() => setTab('lan')}
            data-testid="contacts-tab-lan"
          >
            <Radar size={15} aria-hidden="true" />
            <span>内网检索 (IPOP 模式)</span>
          </RaisedButton>
        </div>
      </SoftCard>

      {tab === 'directory' ? (
        <>
          <SoftCard>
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
                });
                setName('');
                setOrgName('');
                setRole('');
              }}
              className="responsive-form-grid"
            >
              <RecessedInput aria-label="联系人姓名" placeholder="姓名" value={name} onChange={(e) => setName(e.target.value)} />
              <RecessedInput aria-label="所属单位" placeholder="单位（如 PCB厂 / TI / 实验室）" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
              <RecessedInput aria-label="角色岗位" placeholder="角色（如 FAE / FPGA验证）" value={role} onChange={(e) => setRole(e.target.value)} />
              <RaisedButton type="submit" variant="primary">添加联系人</RaisedButton>
            </form>
          </SoftCard>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 16 }}>
            {contacts.map((c) => (
              <SoftCard key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 16, fontWeight: 600 }}>{c.name}</strong>
                  <span className="neu-pill">{c.orgName}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{c.role}</div>
                {c.lanIp && (
                  <div className="neu-pill font-mono-tech" style={{ alignSelf: 'flex-start', color: 'var(--color-mint-text)' }}>
                    LAN {c.lanIp} · {c.lanHostname || c.lanVendor || '在线'}
                  </div>
                )}
              </SoftCard>
            ))}
          </div>
        </>
      ) : (
        <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <RecessedInput
              aria-label="私有内网 CIDR 网段"
              data-testid="lan-cidr-input"
              className="font-mono-tech"
              style={{ flex: 1, minWidth: 220 }}
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              placeholder="输入私有网段，如 192.168.1.0/24"
            />
            <RaisedButton
              variant="primary"
              disabled={lanScanning}
              data-testid="lan-scan-start-btn"
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => runLanScan(cidr, [22, 80, 443, 445, 3389, 8080])}
            >
              <Radar size={15} aria-hidden="true" />
              <span>{lanScanning ? '检索中...' : '开始内网检索'}</span>
            </RaisedButton>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              data-testid="lan-auto-import-toggle"
              checked={autoImportLanHosts}
              onChange={(e) => setAutoImportLanHosts(e.target.checked)}
            />
            <span>检索完成后自动去重同步至通讯录（按 IP / MAC 匹配更新，无须逐条手动点录入）</span>
          </label>

          {lanError && (
            <div role="alert" data-testid="lan-scan-error" className="neu-pill" style={{ color: 'var(--color-coral-text)', padding: '8px 14px' }}>
              {lanError}
            </div>
          )}

          <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {lanHosts.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                仅允许扫描 RFC 1918 私有内网（10/8、172.16/12、192.168/16，上限 /22）。点击「开始内网检索」发现同网段同事主机与测试仪器。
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
                    {alreadySynced ? (
                      <span className="neu-pill" style={{ color: 'var(--color-mint-text)' }}>
                        已同步至通讯录
                      </span>
                    ) : (
                      <RaisedButton onClick={() => bindLanHostToContact(h)}>录入通讯录</RaisedButton>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </SoftCard>
      )}
    </div>
  );
};

export const AgentPage: React.FC = () => {
  const { mcpConfig, mcpAudits, setMcpMode, rotateMcpToken, undoMcpAudit, setAgentDockOpen } = useSloganStore();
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
