import React from 'react';
import { useAppStore } from '../store/store';
import * as api from '../api';
import { Avatar } from '../avatar/Avatar';

export type NavRoute = 'home' | 'chat' | 'feed' | 'ideas' | 'goals' | 'library' | 'timeline' | 'reminders' | 'inbox' | 'memory' | 'skills' | 'settings' | 'budget';
const NAV: { id: NavRoute; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Home', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m3 10.5 9-8 9 8V21a1 1 0 0 1-1 1h-4.5v-6h-7v6H4a1 1 0 0 1-1-1Z" /></svg> },
  { id: 'chat', label: 'Chat', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z" /></svg> },
  { id: 'feed', label: 'Feed', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10" /></svg> },
  { id: 'ideas', label: 'Ideas', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 18h6M10 22h4M8.5 14a5.5 5.5 0 0 1 7 0l.5 4H8l.5-4ZM12 2.5a5.5 5.5 0 0 1 5.5 5.5c0 2-1.3 3.4-2.5 4.5H9C7.7 11.4 6.5 10 6.5 8A5.5 5.5 0 0 1 12 2.5Z" /></svg> },
  { id: 'goals', label: 'Goals', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></svg> },
  { id: 'library', label: 'Library', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 19.5V6a2 2 0 0 1 2-2h13v13H6a2 2 0 0 0-2 2Zm0 0A2 2 0 0 0 6 21h13v-4" /></svg> },
  { id: 'timeline', label: 'Timeline', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></svg> },
  { id: 'reminders', label: 'Reminders', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7Zm-4 9a2 2 0 0 1-4 0" /></svg> },
  { id: 'inbox', label: 'Inbox', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M22 12h-5l-2 3H9l-2-3H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1Z" /></svg> },
  { id: 'memory', label: 'Memory', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9.5 3a3 3 0 0 1 5 0 3.5 3.5 0 0 1 2.5 3.2A3.5 3.5 0 0 1 19 9c0 1-.5 2-1.2 2.7A3.8 3.8 0 0 1 19.5 14 3.5 3.5 0 0 1 15 17.3 3.8 3.8 0 0 1 15 20.5a3.5 3.5 0 0 1-5 .3 3 3 0 0 1-4.5-2.5 3.5 3.5 0 0 1-2.2-3.2A3.8 3.8 0 0 1 2.5 12 3.5 3.5 0 0 1 5.5 8.7 3.8 3.8 0 0 1 5 6.2 3.5 3.5 0 0 1 9.5 3Z" /></svg> },
  { id: 'skills', label: 'Skills', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7Z" /></svg> },
  { id: 'settings', label: 'Settings', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2Z" /></svg> },
];

export function useHashRoute(): [NavRoute, (r: NavRoute) => void] {
  const parse = (): NavRoute => {
    const h = window.location.hash.replace(/^#\//, '').replace(/^#/, '');
    const first = h.split('/')[0] ?? 'chat';
    return NAV.some((n) => n.id === first) || first === 'budget' ? (first as NavRoute) : 'chat';
  };
  const [route, setRoute] = React.useState<NavRoute>(parse);
  React.useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = React.useCallback((r: NavRoute) => { window.location.hash = `#/${r}`; }, []);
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
  const approvalsPending = useAppStore((s) => s.approvalsPending);
  const [menu, setMenu] = React.useState<{ id: number; name: string; x: number; y: number } | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState('');

  const go = (r: NavRoute) => { onNavigate(r); setDrawer(false); };
  const load = React.useCallback(async () => { try { const d = await api.listChats(); setChats(d.chats); if (currentChatId == null && d.chats.length) setCurrentChatId(d.chats[0]?.id ?? null); } catch { /* ignore */ } }, [currentChatId, setChats, setCurrentChatId]);
  React.useEffect(() => { void load(); }, [load]);

  const drawerRef = React.useRef<HTMLElement>(null);
  const menuBtnRef = React.useRef<HTMLButtonElement>(null);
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
    const nav = drawerRef.current?.querySelector<HTMLElement>('.nav-item');
    nav?.focus();
  }, [drawerOpen]);

  return (
    <>
      <button id="menu-btn" ref={menuBtnRef} className="menu-btn" aria-label="Open menu" title="Open menu" aria-expanded={drawerOpen} aria-controls="sidebar" onClick={() => setDrawer(!drawerOpen)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      {drawerOpen && <button type="button" className="drawer-scrim" aria-label="Close menu" onClick={() => setDrawer(false)} />}
      <aside id="sidebar" ref={drawerRef} className={`sidebar${drawerOpen ? ' open' : ''}`} aria-label="Main navigation" {...(drawerOpen ? { role: 'dialog', 'aria-modal': true } : {})}>
        <div className="brand"><Avatar size="sm" /><span className="brand-name">{profile.name}</span></div>
        <button className="brand-status" aria-haspopup="dialog" aria-label="Open status panel" onClick={() => setStatusOpen(true)}>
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
              {n.id === 'inbox' && approvalsPending > 0 && <span className="nav-badge">{approvalsPending}</span>}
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
