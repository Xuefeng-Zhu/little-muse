import React from 'react';
import { useAppStore } from '../store/store';
import * as api from '../api';
import { Avatar } from '../avatar/Avatar';

export type NavRoute = 'home' | 'chat' | 'discover' | 'goals' | 'library' | 'settings';

const NAV: { id: NavRoute; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Home', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m3 10.5 9-8 9 8V21a1 1 0 0 1-1 1h-4.5v-6h-7v6H4a1 1 0 0 1-1-1Z" /></svg> },
  { id: 'chat', label: 'Chat', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z" /></svg> },
  { id: 'discover', label: 'Discover', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="m15 9-1.5 4.5L9 15l1.5-4.5L15 9Z" /></svg> },
  { id: 'goals', label: 'Goals', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></svg> },
  { id: 'library', label: 'Library', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 19.5V6a2 2 0 0 1 2-2h13v13H6a2 2 0 0 0-2 2Zm0 0A2 2 0 0 0 6 21h13v-4" /></svg> },
];
export const SETTINGS_ITEM: { id: NavRoute; label: string; icon: React.ReactNode } = {
  id: 'settings', label: 'Settings', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2Z" /></svg>,
};

const NEW_ROUTES: NavRoute[] = ['home', 'chat', 'discover', 'goals', 'library', 'settings'];

// Old single-screen routes redirect to their new home (nothing is lost).
// Status-sheet redirects open the sheet on the right tab; Skills/Budget open
// the matching Settings section; Feed/Ideas open Discover tabs.
function parseHash(): { route: NavRoute; raw: string; sub: string } {
  const h = window.location.hash.replace(/^#\//, '').replace(/^#/, '');
  const parts = h.split('/').filter(Boolean);
  const first = parts[0] ?? 'chat';
  const sub = parts[1] ?? '';
  if (first === 'discover' || first === 'feed' || first === 'ideas') {
    return { route: 'discover', raw: first, sub };
  }
  if (first === 'timeline' || first === 'reminders' || first === 'inbox' || first === 'memory') {
    return { route: 'chat', raw: first, sub };
  }
  if (first === 'skills' || first === 'budget') return { route: 'settings', raw: first, sub };
  if ((NEW_ROUTES as string[]).includes(first)) return { route: first as NavRoute, raw: first, sub };
  return { route: 'chat', raw: first, sub };
}

function applyLegacyRedirect(raw: string, sub: string) {
  if (!raw) return;
  const st = useAppStore.getState();
  if (raw === 'feed') { st.setDiscoverTab('feed'); window.location.hash = '#/discover/feed'; return; }
  if (raw === 'ideas') { st.setDiscoverTab('ideas'); window.location.hash = '#/discover/ideas'; return; }
  if (raw === 'discover') {
    const tab = sub === 'ideas' ? 'ideas' : 'feed';
    if (useAppStore.getState().discoverTab !== tab) useAppStore.getState().setDiscoverTab(tab);
    if (sub !== 'feed' && sub !== 'ideas' && window.location.hash !== '#/discover/feed') {
      // Bare #/discover stays; tab seeding uses the sub tab only when present.
      st.setDiscoverTab(tab);
    }
    return;
  }
  if (raw === 'timeline') { st.openStatusTab('activity', 'timeline'); if (window.location.hash !== '#/chat') window.location.hash = '#/chat'; return; }
  if (raw === 'reminders') { st.openStatusTab('activity', 'scheduled'); if (window.location.hash !== '#/chat') window.location.hash = '#/chat'; return; }
  if (raw === 'inbox') { st.openStatusTab('inbox'); if (window.location.hash !== '#/chat') window.location.hash = '#/chat'; return; }
  if (raw === 'memory') { st.openStatusTab('memory'); if (window.location.hash !== '#/chat') window.location.hash = '#/chat'; return; }
  if (raw === 'skills') { st.setSettingsSection('Skills'); if (window.location.hash !== '#/settings') window.location.hash = '#/settings'; return; }
  if (raw === 'budget') { st.setSettingsSection('Budget'); if (window.location.hash !== '#/settings') window.location.hash = '#/settings'; return; }
}

export function useHashRoute(): [NavRoute, (r: NavRoute) => void] {
  const [route, setRoute] = React.useState<NavRoute>(() => parseHash().route);
  React.useEffect(() => {
    const on = () => {
      const p = parseHash();
      setRoute(p.route);
      applyLegacyRedirect(p.raw, p.sub);
    };
    window.addEventListener('hashchange', on);
    on();
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = React.useCallback((r: NavRoute) => {
    if (r === 'discover') {
      const tab = useAppStore.getState().discoverTab;
      window.location.hash = tab === 'ideas' ? '#/discover/ideas' : '#/discover/feed';
      return;
    }
    window.location.hash = `#/${r}`;
  }, []);
  return [route, go];
}

export function Sidebar({ route, onNavigate }: { route: NavRoute; onNavigate: (r: NavRoute) => void }) {
  const drawerOpen = useAppStore((s) => s.drawerOpen);
  const setDrawer = useAppStore((s) => s.setDrawerOpen);
  const chats = useAppStore((s) => s.chats);
  const currentChatId = useAppStore((s) => s.currentChatId);
  const setChats = useAppStore((s) => s.setChats);
  const setCurrentChatId = useAppStore((s) => s.setCurrentChatId);
  const profile = useAppStore((s) => s.profile);
  const status = useAppStore((s) => s.status);
  const streaming = useAppStore((s) => s.streaming);
  const setStatusOpen = useAppStore((s) => s.setStatusOpen);
  const [menu, setMenu] = React.useState<{ id: number; name: string; x: number; y: number } | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState('');

  const go = (r: NavRoute) => { onNavigate(r); setDrawer(false); };
  const load = React.useCallback(async () => { try { const d = await api.listChats(); setChats(d.chats); if (currentChatId == null && d.chats.length) setCurrentChatId(d.chats[0]?.id ?? null); } catch { /* ignore */ } }, [currentChatId, setChats, setCurrentChatId]);
  React.useEffect(() => { void load(); }, [load]);

  const drawerRef = React.useRef<HTMLElement>(null);
  const menuBtnRef = React.useRef<HTMLButtonElement>(null);
  const closeBtnRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawer(false);
        menuBtnRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen, setDrawer]);
  React.useEffect(() => {
    if (!drawerOpen) return;
    closeBtnRef.current?.focus();
  }, [drawerOpen]);

  const touchStartX = React.useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0]?.clientX ?? null; };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current == null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    if (endX - touchStartX.current < -40) setDrawer(false);
    touchStartX.current = null;
  };

  return (
    <>
      <button
        id="menu-btn"
        ref={menuBtnRef}
        className="menu-btn"
        aria-label="Open menu"
        title="Open menu"
        aria-expanded={drawerOpen}
        aria-controls="sidebar"
        aria-hidden={drawerOpen || undefined}
        tabIndex={drawerOpen ? -1 : 0}
        data-hidden={drawerOpen || undefined}
        onClick={() => setDrawer(!drawerOpen)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      {drawerOpen && <button type="button" className="drawer-scrim" aria-label="Close menu" onClick={() => setDrawer(false)} />}
      <aside id="sidebar" data-testid="sidebar" ref={drawerRef} className={`sidebar${drawerOpen ? ' open' : ''}`} aria-label="Main navigation" {...(drawerOpen ? { role: 'dialog', 'aria-modal': true } : {})} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="brand"><Avatar size="sm" /><span className="brand-name">{profile.name}</span></div>
        <button ref={closeBtnRef} className="drawer-close" data-testid="drawer-close" aria-label="Close menu" title="Close menu" onClick={() => setDrawer(false)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <button className="brand-status" aria-haspopup="dialog" aria-label={`${profile.name} ${streaming ? 'Working…' : status.text} — Open status panel`} onClick={() => { setStatusOpen(true); setDrawer(false); }}>
          <Avatar size="sm" />
          <span className="brand-status-text">
            <span className="brand-status-name">{profile.name}</span>
            <span className="brand-status-sub" role="status" aria-live="polite" aria-atomic="true"><span className={`status-dot${streaming || status.statusKind === 'running' ? ' working' : ''}`} aria-hidden="true" /><span key={status.statusKind + '|' + (streaming ? 's' : 'n')}>{streaming ? 'Working…' : status.text}</span></span>
          </span>
        </button>
        <nav className="main-nav" aria-label="Sections">
          {NAV.map((n) => (
            <button key={n.id} data-tab={n.id} aria-current={route === n.id ? 'page' : undefined} className="nav-item" onClick={() => go(n.id)}>
              <span className="nav-icon" aria-hidden="true">{n.icon}</span><span className="nav-label">{n.label}</span>
            </button>
          ))}
        </nav>
        <section className="side-chats" aria-label="Chats">
          <div className="side-chats-head">
            <span className="side-chats-title">Chats</span>
            <button className="icon-btn icon-btn-sm" title="New chat" aria-label="New chat" aria-expanded={createOpen} onClick={() => setCreateOpen(!createOpen)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
          </div>
          <ul className="chatlist">
            {chats.map((c) => (
              <li key={c.id} className={c.id === currentChatId ? 'active' : ''}>
                <button type="button" className="chat-open-btn" aria-label={`Open chat ${c.name}`} onClick={() => { setCurrentChatId(c.id); go('chat'); }}>
                  <span className="chat-name">{c.name}{c.is_main ? ' (main)' : ''}</span>
                </button>
                <button className="chat-kebab" aria-label={`Chat options for ${c.name}`} title={`Chat options for ${c.name}`} aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ id: c.id, name: c.name, x: Math.min(r.left, window.innerWidth - 180), y: r.bottom + 4 }); }}>…</button>
              </li>
            ))}
          </ul>
          {createOpen && (
            <div className="chat-create">
              <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New chat name…" aria-label="New chat name"
                onKeyDown={(e) => { if (e.key === 'Enter') void (async () => { const c = await api.createChat(newName.trim() || 'Untitled chat'); setCurrentChatId(c.id); setNewName(''); setCreateOpen(false); void load(); })(); if (e.key === 'Escape') setCreateOpen(false); }} />
              <button className="go go-sm" onClick={() => void (async () => { const c = await api.createChat(newName.trim() || 'Untitled chat'); setCurrentChatId(c.id); setNewName(''); setCreateOpen(false); void load(); })()}>Create</button>
            </div>
          )}
        </section>
        <div className="side-footer">
          <button data-tab="settings" aria-current={route === 'settings' ? 'page' : undefined} className="nav-item" onClick={() => go('settings')}>
            <span className="nav-icon" aria-hidden="true">{SETTINGS_ITEM.icon}</span><span className="nav-label">Settings</span>
          </button>
          <button className="side-user" aria-haspopup="dialog" aria-label={`${profile.name} ${streaming ? 'Working…' : status.text} — Open status panel`} onClick={() => { setStatusOpen(true); setDrawer(false); }}>
            <Avatar size="sm" />
            <span className="side-user-text">
              <span className="side-user-name">{profile.name}</span>
              <span className="side-user-status" role="status" aria-live="polite" aria-atomic="true"><span className={`status-dot${streaming || status.statusKind === 'running' ? ' working' : ''}`} aria-hidden="true" /><span key={status.statusKind + '|' + (streaming ? 's' : 'n')}>{streaming ? 'Working…' : status.text}</span></span>
            </span>
          </button>
        </div>
        {menu && (
          <div className="chat-menu" role="menu" style={{ top: menu.y, left: menu.x }}>
            <button role="menuitem" onClick={() => { const name = window.prompt('New name for this chat:'); if (name?.trim()) void api.renameChat(menu.id, name.trim()).then(() => void load()); setMenu(null); }}>Rename</button>
            <button role="menuitem" onClick={() => { void api.archiveChat(menu.id).then(async () => { if (currentChatId === menu.id) setCurrentChatId(null); setMenu(null); await load(); }); }}>Archive</button>
          </div>
        )}
      </aside>
    </>
  );
}
