import React from 'react';
import {
  CheckSquare,
  FolderKanban,
  Network,
  LayoutDashboard,
  BookOpen,
  Library,
  Users,
  Bot,
  Inbox,
  StickyNote,
  Settings,
  Sun,
  Moon,
} from 'lucide-react';
import { NAV_LABELS, useSloganStore } from '../../stores/useSloganStore';
import type { PrimaryNavId } from '../../types/slogan';
import { RaisedButton } from '../../components/Neumorphic';

const PRIMARY_ICONS: Record<PrimaryNavId, React.ReactNode> = {
  todos: <CheckSquare size={17} aria-hidden="true" />,
  projects: <FolderKanban size={17} aria-hidden="true" />,
  mindmap: <Network size={17} aria-hidden="true" />,
  workbench: <LayoutDashboard size={17} aria-hidden="true" />,
  knowledge: <BookOpen size={17} aria-hidden="true" />,
  library: <Library size={17} aria-hidden="true" />,
  contacts: <Users size={17} aria-hidden="true" />,
  agent: <Bot size={17} aria-hidden="true" />,
};

export const Sidebar: React.FC = () => {
  const {
    activeRoute,
    navOrder,
    hiddenNavIds,
    deskItems,
    theme,
    setRoute,
    setTheme,
  } = useSloganStore();

  const visiblePrimary = navOrder.filter((id) => !hiddenNavIds.includes(id));
  const unplacedDesk = deskItems.filter((d) => d.status === 'new').length;

  return (
    <aside className="app-sidebar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 6px 8px' }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 4,
            background: 'var(--surface-white-page)',
            border: '1px solid var(--color-hairline)',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--text-primary)',
            fontWeight: 600,
            fontSize: 14,
            flexShrink: 0,
          }}
          aria-hidden="true"
        >
          S
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.25 }}>Slogan</div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>工程画布与变更大脑</div>
        </div>
      </div>

      <nav aria-label="主导航" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {visiblePrimary.map((id, idx) => (
          <RaisedButton
            key={id}
            className="nav-item-btn"
            active={activeRoute === id}
            aria-current={activeRoute === id ? 'page' : undefined}
            data-testid={`nav-${id}`}
            onClick={() => setRoute(id)}
          >
            <span style={{ color: activeRoute === id ? 'var(--color-blurple)' : 'var(--text-secondary)', display: 'inline-flex' }}>
              {PRIMARY_ICONS[id]}
            </span>
            <span style={{ flex: 1, textAlign: 'left' }}>{NAV_LABELS[id]}</span>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }} className="font-mono-tech">
              Alt+{idx + 1}
            </span>
          </RaisedButton>
        ))}
      </nav>

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 10, borderTop: '1px solid var(--color-hairline)' }}>
        <RaisedButton
          className="nav-item-btn"
          active={activeRoute === 'desk'}
          data-testid="nav-desk"
          onClick={() => setRoute('desk')}
        >
          <Inbox size={16} aria-hidden="true" />
          <span style={{ flex: 1, textAlign: 'left' }}>案头收件箱</span>
          {unplacedDesk > 0 && (
            <span className="neu-pill tabular-nums" style={{ color: 'var(--color-blurple-text)' }}>
              {unplacedDesk}
            </span>
          )}
        </RaisedButton>
        <RaisedButton
          className="nav-item-btn"
          active={activeRoute === 'notes'}
          data-testid="nav-notes"
          onClick={() => setRoute('notes')}
        >
          <StickyNote size={16} aria-hidden="true" />
          <span style={{ flex: 1, textAlign: 'left' }}>随手记</span>
        </RaisedButton>
        <div style={{ display: 'flex', gap: 10 }}>
          <RaisedButton
            className="nav-item-btn"
            style={{ flex: 1 }}
            active={activeRoute === 'settings'}
            data-testid="nav-settings"
            onClick={() => setRoute('settings')}
          >
            <Settings size={16} aria-hidden="true" />
            <span>设置</span>
          </RaisedButton>
          <RaisedButton
            aria-label={theme === 'light' ? '切换暗色模式' : '切换浅色米纸模式'}
            data-testid="theme-toggle-btn"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            style={{ padding: '6px 8px' }}
          >
            {theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
          </RaisedButton>
        </div>
      </div>
    </aside>
  );
};
