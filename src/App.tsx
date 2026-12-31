import React, { useEffect } from 'react';
import { Search, GitCommitHorizontal, HelpCircle } from 'lucide-react';
import { NAV_LABELS, useSloganStore } from './stores/useSloganStore';
import { Sidebar } from './features/nav/Sidebar';
import { MindmapPage } from './features/mindmap/MindmapPage';
import {
  DeskPage,
  ProjectsPage,
  QuickNotesPage,
  SettingsPage,
  TodosPage,
  WorkbenchPage,
} from './features/pages/CorePages';
import { AgentPage, ContactsPage, KnowledgePage, LibraryPage } from './features/pages/DomainPages';
import { GlobalOverlays } from './features/overlays/GlobalOverlays';
import { RaisedButton } from './components/Neumorphic';

export const App: React.FC = () => {
  const {
    activeRoute,
    navOrder,
    hiddenNavIds,
    sidebarWidth,
    sidebarCollapsed,
    changeQueue,
    selectedFileId,
    previewFileId,
    agentDockOpen,
    setRoute,
    setSearchOpen,
    setPreviewFileId,
    setChangeQueueOpen,
    setAgentDockOpen,
    setShortcutHelpOpen,
    toggleSidebarCollapsed,
    toggleHideSelectedFile,
    undoMindmap,
    redoMindmap,
  } = useSloganStore();

  const pendingChanges = changeQueue.filter((q) => q.status === 'pending').length;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAgentDockOpen(!agentDockOpen);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'b' || e.key === '\\')) {
        e.preventDefault();
        toggleSidebarCollapsed();
        return;
      }
      if (e.altKey && e.key >= '1' && e.key <= '8') {
        const visible = navOrder.filter((id) => !hiddenNavIds.includes(id));
        const idx = Number(e.key) - 1;
        if (visible[idx]) {
          e.preventDefault();
          setRoute(visible[idx]);
        }
        return;
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setPreviewFileId(null);
        setChangeQueueOpen(false);
        setShortcutHelpOpen(false);
        return;
      }
      if (inInput) return;

      if (e.key === '?') {
        setShortcutHelpOpen(true);
      } else if (e.code === 'Space' && activeRoute === 'mindmap' && selectedFileId) {
        e.preventDefault();
        setPreviewFileId(previewFileId ? null : selectedFileId);
      } else if (e.key.toLowerCase() === 'h' && activeRoute === 'mindmap') {
        toggleHideSelectedFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && activeRoute === 'mindmap') {
        e.preventDefault();
        if (e.shiftKey) redoMindmap();
        else undoMindmap();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && activeRoute === 'mindmap') {
        e.preventDefault();
        redoMindmap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeRoute,
    agentDockOpen,
    hiddenNavIds,
    navOrder,
    previewFileId,
    redoMindmap,
    selectedFileId,
    setAgentDockOpen,
    setChangeQueueOpen,
    setPreviewFileId,
    setRoute,
    setSearchOpen,
    setShortcutHelpOpen,
    toggleSidebarCollapsed,
    toggleHideSelectedFile,
    undoMindmap,
  ]);

  const effectiveSidebarWidth = sidebarCollapsed ? '56px' : `${sidebarWidth}px`;

  return (
    <div
      className="app-shell"
      style={{ '--sidebar-width': effectiveSidebarWidth } as React.CSSProperties}
    >
      <a href="#main-content" className="skip-link">
        跳转至主内容区
      </a>
      <Sidebar />
      <div className="app-main-wrap">
        <header className="app-topbar">
          <div style={{ fontWeight: 600, fontSize: 16 }}>{NAV_LABELS[activeRoute]}</div>
          <div style={{ flex: 1 }} />
          <RaisedButton onClick={() => setSearchOpen(true)} data-testid="topbar-search-btn">
            <Search size={15} aria-hidden="true" />
            <span>全局穿透搜索</span>
            <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              Ctrl+F
            </span>
          </RaisedButton>
          <RaisedButton onClick={() => setChangeQueueOpen(true)} data-testid="topbar-change-queue-btn">
            <GitCommitHorizontal size={15} aria-hidden="true" />
            <span>待记变更</span>
            <span className="neu-pill tabular-nums" style={{ color: pendingChanges > 0 ? 'var(--color-blurple-text)' : 'var(--text-secondary)' }}>
              {pendingChanges}
            </span>
          </RaisedButton>
          <RaisedButton aria-label="快捷键速查" onClick={() => setShortcutHelpOpen(true)}>
            <HelpCircle size={16} aria-hidden="true" />
          </RaisedButton>
        </header>

        <main id="main-content" className="app-content" tabIndex={-1}>
          {activeRoute === 'todos' && <TodosPage />}
          {activeRoute === 'projects' && <ProjectsPage />}
          {activeRoute === 'mindmap' && <MindmapPage />}
          {activeRoute === 'workbench' && <WorkbenchPage />}
          {activeRoute === 'knowledge' && <KnowledgePage />}
          {activeRoute === 'library' && <LibraryPage />}
          {activeRoute === 'contacts' && <ContactsPage />}
          {activeRoute === 'agent' && <AgentPage />}
          {activeRoute === 'desk' && <DeskPage />}
          {activeRoute === 'notes' && <QuickNotesPage />}
          {activeRoute === 'settings' && <SettingsPage />}
        </main>
      </div>
      <GlobalOverlays />
    </div>
  );
};
