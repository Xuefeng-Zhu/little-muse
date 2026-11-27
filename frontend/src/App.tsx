import React from 'react';
import { Sidebar, useHashRoute, type NavRoute } from './components/Sidebar';
import { Header } from './components/Header';
import { StatusSheet } from './components/StatusSheet';
import { AvatarPickerSheet } from './avatar/AvatarPickerSheet';
import { ToastHost } from './components/ui';
import { ChatScreen } from './screens/ChatScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { DiscoverScreen } from './screens/DiscoverScreen';
import { GoalsScreen } from './screens/GoalsScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { useAppStore, applyTheme } from './store/store';
import { preloadAvatar, preloadPickerIdles } from './avatar/avatarChars';
import * as api from './api';

type QsItem = { kind: string; label: string; run: () => void };

function QuickSwitcher({ onClose, go }: { onClose: () => void; go: (r: NavRoute) => void }) {
  const chats = useAppStore((s) => s.chats);
  const setCurrentChatId = useAppStore((s) => s.setCurrentChatId);
  const [q, setQ] = React.useState('');
  const [files, setFiles] = React.useState<string[]>([]);
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => { inputRef.current?.focus(); }, []);
  React.useEffect(() => {
    api.listMemoryFiles().then((d) => setFiles(d.files || [])).catch(() => undefined);
  }, []);

  const items: QsItem[] = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (label: string) => !needle || label.toLowerCase().includes(needle);
    const out: QsItem[] = [];
    const st = useAppStore.getState();
    const nav: { label: string; run: () => void }[] = [
      { label: 'Home', run: () => go('home') },
      { label: 'Chat', run: () => go('chat') },
      { label: 'Discover', run: () => go('discover') },
      { label: 'Feed', run: () => { st.setDiscoverTab('feed'); window.location.hash = '#/discover/feed'; } },
      { label: 'Ideas', run: () => { st.setDiscoverTab('ideas'); window.location.hash = '#/discover/ideas'; } },
      { label: 'Goals', run: () => go('goals') },
      { label: 'Library', run: () => go('library') },
      { label: 'Settings', run: () => go('settings') },
      { label: 'Activity', run: () => st.openStatusTab('activity') },
      { label: 'Timeline', run: () => st.openStatusTab('activity', 'timeline') },
      { label: 'Reminders', run: () => st.openStatusTab('activity', 'scheduled') },
      { label: 'Scheduled tasks', run: () => st.openStatusTab('activity', 'scheduled') },
      { label: 'Approvals', run: () => st.openStatusTab('approvals') },
      { label: 'Connectors', run: () => st.openStatusTab('connectors') },
      { label: 'Memory', run: () => st.openStatusTab('memory') },
      { label: 'Inbox', run: () => st.openStatusTab('inbox') },
      { label: 'Skills', run: () => { st.setSettingsSection('Skills'); go('settings'); } },
      { label: 'Budget', run: () => { st.setSettingsSection('Budget'); go('settings'); } },
    ];
    for (const s of nav) {
      if (match(s.label)) out.push({ kind: 'Screen', label: s.label, run: s.run });
    }
    for (const c of chats) {
      if (match(c.name)) out.push({ kind: 'Chat', label: c.name, run: () => { setCurrentChatId(c.id); go('chat'); } });
    }
    for (const f of files) {
      if (match(f)) out.push({ kind: 'Memory', label: f, run: () => useAppStore.getState().openStatusTab('memory') });
    }
    return out;
  }, [q, chats, files, go, setCurrentChatId]);

  React.useEffect(() => { setActive(0); }, [q]);

  const choose = (idx: number) => {
    const item = items[idx];
    if (item) item.run();
    onClose();
  };

  return (
    <div className="qs-wrap">
      <button type="button" className="sheet-scrim" aria-label="Close quick switcher" onClick={onClose} />
      <section className="qs-card" role="dialog" aria-modal="true" aria-label="Quick switcher">
        <label className="visually-hidden" htmlFor="qs-input">Quick switcher</label>
        <input id="qs-input" ref={inputRef} className="qs-input" type="text" placeholder="Jump to a screen, chat, or memory file…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }} />
        <div className="qs-list" role="listbox" aria-label="Results">
          {items.map((item, idx) => (
            <button key={item.kind + item.label} type="button" role="option" aria-selected={idx === active} data-active={idx === active} className="qs-item" onClick={() => choose(idx)} onMouseEnter={() => setActive(idx)}>
              <span className="qs-kind">{item.kind}</span>
              <span>{item.label}</span>
            </button>
          ))}
          {!items.length && <div className="qs-empty">No matches.</div>}
        </div>
      </section>
    </div>
  );
}

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = (el as HTMLElement).tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

export function App() {
  const [route, go] = useHashRoute();
  const [qsOpen, setQsOpen] = React.useState(false);
  const setStatusOpen = useAppStore((s) => s.setStatusOpen);
  const theme = useAppStore((s) => s.theme);
  const err = useAppStore((s) => s.err);
  const banner = useAppStore((s) => s.banner);
  const setErr = useAppStore((s) => s.setErr);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const setProfile = useAppStore((s) => s.setProfile);
  const setHealth = useAppStore((s) => s.setHealth);
  const setNow = useAppStore((s) => s.setNow);

  React.useEffect(() => { applyTheme(theme); }, [theme]);
  const profileChar = useAppStore((s) => s.profile.character);
  React.useEffect(() => { preloadAvatar(profileChar || 'boone'); preloadPickerIdles(); }, [profileChar]);
  React.useEffect(() => {
    api.setApiErrorHandler((msg) => setErr(msg));
    void (async () => {
      try { setProfile(await api.getAvatarProfile()); } catch { /* defaults */ }
      try { setHealth(await api.getHealth()); } catch { /* ignore */ }
      await refreshAll();
    })();
    const t = setInterval(() => { if (!document.hidden) void refreshAll(); }, 30000);
    const clock = setInterval(() => setNow(Date.now()), 30000);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (Boolean(window.matchMedia?.('(min-width: 1024px)').matches)) setQsOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') { setQsOpen(false); useAppStore.getState().setStatusOpen(false); useAppStore.getState().setDrawerOpen(false); return; }
      if (e.key === '/' && !isTypingTarget(document.activeElement)) {
        const inp = document.getElementById('chat-input') as HTMLInputElement | null;
        if (inp) { e.preventDefault(); inp.focus(); }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const target = document.activeElement as HTMLElement | null;
        const list = target?.closest?.('.two-pane-list') ?? null;
        if (list) {
          e.preventDefault();
          const rows = Array.from(list.querySelectorAll<HTMLElement>('.list-row[tabIndex="0"], button.list-row, .list-row button'));
          if (!rows.length) return;
          const idx = rows.indexOf(target as HTMLElement);
          const next = e.key === 'ArrowDown' ? Math.min(idx + 1, rows.length - 1) : Math.max(idx - 1, 0);
          rows[next]?.focus();
          rows[next]?.click();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    // deep-linkable + screenshot automation
    (window as unknown as { __lmGo?: (r: string) => void }).__lmGo = (r: string) => { window.location.hash = `#/${r}`; };
    // prefill Discuss text if set
    const disc = (() => { try { return sessionStorage.getItem('lm-discuss'); } catch { return null; } })();
    if (disc) {
      const poll = setInterval(() => {
        const inp = document.getElementById('chat-input') as HTMLInputElement | null;
        if (inp && route === 'chat') { inp.value = disc; inp.focus(); inp.dispatchEvent(new Event('input', { bubbles: true })); try { sessionStorage.removeItem('lm-discuss'); } catch { /* ignore */ } clearInterval(poll); }
      }, 100);
      setTimeout(() => clearInterval(poll), 5000);
    }
    return () => { clearInterval(t); clearInterval(clock); document.removeEventListener('keydown', onKey); };
  }, [refreshAll, setHealth, setProfile, setNow, setErr, route]);

  let screen: React.ReactNode;
  switch (route as NavRoute) {
    case 'home': screen = <HomeScreen />; break;
    case 'chat': screen = <ChatScreen />; break;
    case 'discover': screen = <DiscoverScreen />; break;
    case 'goals': screen = <GoalsScreen />; break;
    case 'library': screen = <LibraryScreen />; break;
    case 'settings': screen = <SettingsScreen />; break;
    default: screen = <ChatScreen />; break;
  }

  return (
    <div className="app-shell">
      <a className="skip" href="#main-content">Skip to content</a>
      <Sidebar route={route} onNavigate={go} />
      <main className="content" id="main-content" tabIndex={-1}>
        <Header onOpenStatus={() => setStatusOpen(true)} />
        <div className={`banner${banner ? ' show' : ''}`} role="status">{banner ?? ''}</div>
        {err && <div className="err" role="alert">{err} <button className="link-btn" onClick={() => setErr(null)}>Dismiss</button></div>}
        {screen}
      </main>
      <StatusSheet />
      <AvatarPickerSheet />
      {qsOpen && <QuickSwitcher onClose={() => setQsOpen(false)} go={go} />}
      <ToastHost />
    </div>
  );
}
