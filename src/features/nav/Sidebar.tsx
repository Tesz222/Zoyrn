import React, { useCallback, useEffect, useState } from 'react';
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
  PanelLeftClose,
  PanelLeftOpen,
  GripVertical,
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
    sidebarCollapsed,
    deskItems,
    theme,
    setRoute,
    setTheme,
    reorderNav,
    setSidebarWidth,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
  } = useSloganStore();

  const [draggingId, setDraggingId] = useState<PrimaryNavId | null>(null);
  const [dragOverId, setDragOverId] = useState<PrimaryNavId | null>(null);
  const [isResizing, setIsResizing] = useState(false);

  const visiblePrimary = navOrder.filter((id) => !hiddenNavIds.includes(id));
  const unplacedDesk = deskItems.filter((d) => d.status === 'new').length;

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizing(true);
    },
    []
  );

  useEffect(() => {
    if (!isResizing) return;

    const onMouseMove = (e: MouseEvent) => {
      const nextX = e.clientX;
      if (nextX < 120) {
        setSidebarCollapsed(true);
      } else {
        setSidebarCollapsed(false);
        setSidebarWidth(nextX);
      }
    };

    const onMouseUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    document.body.style.cursor = 'col-resize';

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
    };
  }, [isResizing, setSidebarCollapsed, setSidebarWidth]);

  return (
    <aside
      className={`app-sidebar${sidebarCollapsed ? ' collapsed' : ''}`}
      data-testid="app-sidebar"
      data-collapsed={sidebarCollapsed ? 'true' : 'false'}
    >
      {/* Header: Brand + Collapse / Expand Toggle */}
      <div
        style={{
          display: 'flex',
          flexDirection: sidebarCollapsed ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: sidebarCollapsed ? 'center' : 'space-between',
          gap: sidebarCollapsed ? 6 : 8,
          padding: sidebarCollapsed ? '2px 0 6px' : '4px 4px 8px',
          width: '100%',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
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
            title="Slogan — 工程画布与变更大脑"
            aria-hidden="true"
          >
            S
          </div>
          {!sidebarCollapsed && (
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.25 }}>Slogan</div>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                工程画布与变更大脑
              </div>
            </div>
          )}
        </div>

        <RaisedButton
          aria-label={sidebarCollapsed ? '展开侧边栏 (Ctrl+B)' : '收起为窄边图标栏 (Ctrl+B)'}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? '展开侧边栏 (Ctrl+B)' : '收起为窄边图标栏 (Ctrl+B)'}
          data-testid="sidebar-collapse-btn"
          onClick={toggleSidebarCollapsed}
          style={{ padding: '4px 6px' }}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen size={16} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={16} aria-hidden="true" />
          )}
        </RaisedButton>
      </div>

      {/* Primary 8 Navigation Items (Supports Drag Reorder & Collapsed Icon Rail) */}
      <nav
        aria-label="主导航"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          width: sidebarCollapsed ? 'auto' : '100%',
          alignItems: sidebarCollapsed ? 'center' : 'stretch',
        }}
      >
        {visiblePrimary.map((id, idx) => {
          const isOver = dragOverId === id && draggingId !== id;
          return (
            <RaisedButton
              key={id}
              draggable
              onDragStart={(e) => {
                setDraggingId(id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverId !== id) setDragOverId(id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const from = (draggingId || e.dataTransfer.getData('text/plain')) as PrimaryNavId;
                if (from && from !== id) {
                  reorderNav(from, id);
                }
                setDraggingId(null);
                setDragOverId(null);
              }}
              onDragEnd={() => {
                setDraggingId(null);
                setDragOverId(null);
              }}
              className={`nav-item-btn${sidebarCollapsed ? ' icon-only' : ''}${isOver ? ' drag-over' : ''}`}
              active={activeRoute === id}
              aria-current={activeRoute === id ? 'page' : undefined}
              aria-label={sidebarCollapsed ? `${NAV_LABELS[id]} (Alt+${idx + 1})` : undefined}
              title={sidebarCollapsed ? `${NAV_LABELS[id]} (Alt+${idx + 1})` : '可拖拽调整导航顺序'}
              data-testid={`nav-${id}`}
              onClick={() => setRoute(id)}
            >
              {!sidebarCollapsed && (
                <span className="nav-drag-handle" aria-hidden="true">
                  <GripVertical size={12} />
                </span>
              )}
              <span
                style={{
                  color: activeRoute === id ? 'var(--color-blurple-text)' : 'var(--text-secondary)',
                  display: 'inline-flex',
                }}
              >
                {PRIMARY_ICONS[id]}
              </span>
              {!sidebarCollapsed && (
                <>
                  <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {NAV_LABELS[id]}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }} className="font-mono-tech">
                    Alt+{idx + 1}
                  </span>
                </>
              )}
            </RaisedButton>
          );
        })}
      </nav>

      {/* Bottom Auxiliary Rail */}
      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          paddingTop: 10,
          borderTop: '1px solid var(--color-hairline)',
          width: sidebarCollapsed ? 'auto' : '100%',
          alignItems: sidebarCollapsed ? 'center' : 'stretch',
        }}
      >
        <RaisedButton
          className={`nav-item-btn${sidebarCollapsed ? ' icon-only' : ''}`}
          active={activeRoute === 'desk'}
          aria-label={sidebarCollapsed ? `案头收件箱 (${unplacedDesk} 待归位)` : undefined}
          title={sidebarCollapsed ? `案头收件箱 (${unplacedDesk} 待归位)` : undefined}
          data-testid="nav-desk"
          onClick={() => setRoute('desk')}
        >
          <Inbox size={16} aria-hidden="true" />
          {!sidebarCollapsed ? (
            <>
              <span style={{ flex: 1, textAlign: 'left' }}>案头收件箱</span>
              {unplacedDesk > 0 && (
                <span className="neu-pill tabular-nums" style={{ color: 'var(--color-blurple-text)' }}>
                  {unplacedDesk}
                </span>
              )}
            </>
          ) : (
            unplacedDesk > 0 && <span className="nav-badge-dot" aria-hidden="true" />
          )}
        </RaisedButton>

        <RaisedButton
          className={`nav-item-btn${sidebarCollapsed ? ' icon-only' : ''}`}
          active={activeRoute === 'notes'}
          aria-label={sidebarCollapsed ? '随手记' : undefined}
          title={sidebarCollapsed ? '随手记' : undefined}
          data-testid="nav-notes"
          onClick={() => setRoute('notes')}
        >
          <StickyNote size={16} aria-hidden="true" />
          {!sidebarCollapsed && <span style={{ flex: 1, textAlign: 'left' }}>随手记</span>}
        </RaisedButton>

        <div
          style={{
            display: 'flex',
            flexDirection: sidebarCollapsed ? 'column' : 'row',
            gap: sidebarCollapsed ? 2 : 6,
            alignItems: 'center',
          }}
        >
          <RaisedButton
            className={`nav-item-btn${sidebarCollapsed ? ' icon-only' : ''}`}
            style={sidebarCollapsed ? undefined : { flex: 1 }}
            active={activeRoute === 'settings'}
            aria-label={sidebarCollapsed ? '设置' : undefined}
            title={sidebarCollapsed ? '设置' : undefined}
            data-testid="nav-settings"
            onClick={() => setRoute('settings')}
          >
            <Settings size={16} aria-hidden="true" />
            {!sidebarCollapsed && <span>设置</span>}
          </RaisedButton>
          <RaisedButton
            className={sidebarCollapsed ? 'nav-item-btn icon-only' : undefined}
            aria-label={theme === 'light' ? '切换暗色模式' : '切换浅色米纸模式'}
            title={theme === 'light' ? '切换暗色模式' : '切换浅色米纸模式'}
            data-testid="theme-toggle-btn"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            style={sidebarCollapsed ? undefined : { padding: '6px 8px' }}
          >
            {theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
          </RaisedButton>
        </div>
      </div>

      {/* Right-Edge Drag Splitter (Resize or Snap-to-Collapse) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖拽调节侧边栏宽度（拖窄自动收起，双击重置）"
        title="拖拽调节侧边栏宽度（拖窄自动收起，双击恢复默认）"
        data-testid="sidebar-resizer"
        className={`sidebar-resizer${isResizing ? ' dragging' : ''}`}
        onMouseDown={handleResizeStart}
        onDoubleClick={() => {
          setSidebarCollapsed(false);
          setSidebarWidth(236);
        }}
      />
    </aside>
  );
};
