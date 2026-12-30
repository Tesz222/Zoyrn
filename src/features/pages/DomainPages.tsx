import React, { useMemo, useState } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import hljs from 'highlight.js';
import { Radar, RotateCcw, ShieldCheck, KeyRound, Plus } from 'lucide-react';
import { useSloganStore } from '../../stores/useSloganStore';
import { RaisedButton, RecessedInput, SoftCard } from '../../components/Neumorphic';
import { escapeHtml, sanitizeRenderedHtml } from '../../lib/sanitize';
import type { LibraryItemDTO } from '../../types/slogan';

function renderOfflineMarkdown(md: string): string {
  // Replace inline $...$ with offline KaTeX HTML before markdown parsing
  const withMath = md.replace(/\$([^$\n]+)\$/g, (_, expr: string) => {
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
    return `<pre class="font-mono-tech" style="padding:14px;border-radius:16px;box-shadow:var(--shadow-recessed-sm);overflow:auto"><code>${highlighted}</code></pre>`;
  };
  const rawHtml = marked.parse(withMath, { renderer, async: false }) as string;
  return sanitizeRenderedHtml(rawHtml);
}

export const KnowledgePage: React.FC = () => {
  const { knowledgeDocs, updateKnowledgeDoc, snapshotKnowledgeDoc, restoreKnowledgeDoc } = useSloganStore();
  const [activeId, setActiveId] = useState(knowledgeDocs[0]?.id ?? '');
  const [snapName, setSnapName] = useState('');

  const doc = knowledgeDocs.find((d) => d.id === activeId) ?? knowledgeDocs[0];
  const html = useMemo(() => (doc ? renderOfflineMarkdown(doc.content) : ''), [doc]);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr 260px', gap: 24, height: '100%' }}>
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>知识库文档树</h2>
        {knowledgeDocs.map((d) => (
          <RaisedButton
            key={d.id}
            active={doc?.id === d.id}
            style={{ justifyContent: 'flex-start' }}
            onClick={() => setActiveId(d.id)}
          >
            {d.title}
          </RaisedButton>
        ))}
      </SoftCard>

      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 16, overflow: 'auto' }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>{doc?.title || '未选择文档'}</h1>
        {doc && (
          <>
            <textarea
              aria-label="Markdown 正文编辑"
              className="neu-textarea font-mono-tech"
              rows={8}
              value={doc.content}
              onChange={(e) => updateKnowledgeDoc(doc.id, e.target.value)}
            />
            <div
              aria-label="离线富文本预览"
              style={{ padding: 16, borderRadius: 16, boxShadow: 'var(--shadow-recessed-sm)' }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </>
        )}
      </SoftCard>

      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>版本快照与回滚</h2>
        {doc && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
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
            {doc.snapshots.map((s) => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13 }}>{s.name}</span>
                <RaisedButton onClick={() => restoreKnowledgeDoc(doc.id, s.id)}>回滚</RaisedButton>
              </div>
            ))}
          </>
        )}
      </SoftCard>
    </div>
  );
};

export const LibraryPage: React.FC = () => {
  const { libraryItems, addLibraryItem } = useSloganStore();
  const [category, setCategory] = useState<string>('all');
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');

  const filtered = libraryItems.filter((l) => category === 'all' || l.category === category);
  const categories: [string, string][] = [
    ['all', '全部'],
    ['component_datasheet', '芯片/元器件手册'],
    ['standard_spec', '行业标准'],
    ['research_paper', '科研文献'],
    ['internal_guideline', '内部规范'],
    ['tool_api_doc', '工具/API'],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>通用工程参考资料库</h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {categories.map(([k, label]) => (
              <RaisedButton key={k} active={category === k} onClick={() => setCategory(k)}>
                {label}
              </RaisedButton>
            ))}
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            addLibraryItem({
              category: (category === 'all' ? 'component_datasheet' : category) as LibraryItemDTO['category'],
              code: code.trim() || 'REF-NEW',
              title: title.trim(),
              vendorOrSource: '本地录入',
              status: 'active',
              tags: [],
              note: '',
            });
            setCode('');
            setTitle('');
          }}
          style={{ display: 'grid', gridTemplateColumns: '180px 1fr auto', gap: 12 }}
        >
          <RecessedInput aria-label="资料编号或料号" placeholder="MPN / 标准号 / DOI" value={code} onChange={(e) => setCode(e.target.value)} />
          <RecessedInput aria-label="资料标题" placeholder="输入手册、标准或文献名称..." value={title} onChange={(e) => setTitle(e.target.value)} />
          <RaisedButton type="submit" variant="primary">
            <Plus size={15} aria-hidden="true" />
            <span>录入资料</span>
          </RaisedButton>
        </form>
      </SoftCard>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 24 }}>
        {filtered.map((item) => (
          <SoftCard key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="neu-pill font-mono-tech" style={{ color: 'var(--color-blurple-text)' }}>
                {item.code}
              </span>
              <span className="neu-pill" style={{ color: item.status === 'eol' ? 'var(--color-coral-text)' : 'var(--color-mint-text)' }}>
                {item.status}
              </span>
            </div>
            <strong style={{ fontWeight: 600 }}>{item.title}</strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{item.vendorOrSource}</div>
          </SoftCard>
        ))}
      </div>
    </div>
  );
};

export const ContactsPage: React.FC = () => {
  const { contacts, lanHosts, lanScanning, lanError, addContact, runLanScan, bindLanHostToContact } =
    useSloganStore();
  const [tab, setTab] = useState<'directory' | 'lan'>('directory');
  const [cidr, setCidr] = useState('192.168.1.0/24');
  const [name, setName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [role, setRole] = useState('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>通讯录与内网检索</h1>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            研发协作通讯录 + 参照 IPOP 思路的私有内网主机/MAC/端口检索
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }} role="tablist" aria-label="通讯录视图切换">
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
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 12 }}
            >
              <RecessedInput aria-label="联系人姓名" placeholder="姓名" value={name} onChange={(e) => setName(e.target.value)} />
              <RecessedInput aria-label="所属单位" placeholder="单位（如 PCB厂 / TI / 实验室）" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
              <RecessedInput aria-label="角色岗位" placeholder="角色（如 FAE / FPGA验证）" value={role} onChange={(e) => setRole(e.target.value)} />
              <RaisedButton type="submit" variant="primary">添加联系人</RaisedButton>
            </form>
          </SoftCard>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 24 }}>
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
        <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <RecessedInput
              aria-label="私有内网 CIDR 网段"
              data-testid="lan-cidr-input"
              className="font-mono-tech"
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

          {lanError && (
            <div role="alert" data-testid="lan-scan-error" className="neu-pill" style={{ color: 'var(--color-coral-text)', padding: '10px 16px' }}>
              {lanError}
            </div>
          )}

          <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {lanHosts.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                仅允许扫描 RFC 1918 私有内网（10/8、172.16/12、192.168/16，上限 /22）。点击「开始内网检索」发现同网段同事主机与测试仪器。
              </p>
            ) : (
              lanHosts.map((h) => (
                <div
                  key={h.ip}
                  data-testid={`lan-host-${h.ip}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '140px 160px 160px 120px 1fr auto',
                    gap: 10,
                    alignItems: 'center',
                    padding: '10px 14px',
                    borderRadius: 16,
                    boxShadow: 'var(--shadow-recessed-sm)',
                  }}
                >
                  <span className="font-mono-tech" style={{ fontWeight: 600 }}>{h.ip}</span>
                  <span className="font-mono-tech" style={{ fontSize: 12 }}>{h.hostname || '—'}</span>
                  <span className="font-mono-tech" style={{ fontSize: 12 }}>{h.mac || '跨网段/未知'}</span>
                  <span style={{ fontSize: 12 }}>{h.vendor || '未知厂商'}</span>
                  <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    端口: {h.openPorts.join(', ') || 'ARP在线'}
                  </span>
                  <RaisedButton onClick={() => bindLanHostToContact(h)}>录入通讯录</RaisedButton>
                </div>
              ))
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 1080 }}>
      <SoftCard style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>智能体与本地 MCP 控制中心</h1>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              仅监听 127.0.0.1:{mcpConfig.port} · Bearer 鉴权 · 所有写操作可单步撤销
            </div>
          </div>
          <RaisedButton variant="primary" onClick={() => setAgentDockOpen(true)}>
            打开浮动控制小窗 (Ctrl+J)
          </RaisedButton>
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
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
              gap: 12,
              padding: '10px 14px',
              borderRadius: 16,
              boxShadow: 'var(--shadow-recessed-sm)',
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
