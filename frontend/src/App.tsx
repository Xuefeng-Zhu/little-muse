import React from 'react';
import { Sidebar, useHashRoute, type NavRoute } from './components/Sidebar';
import { Header } from './components/Header';
import { StatusSheet } from './components/StatusSheet';
import { AvatarPickerSheet } from './avatar/AvatarPickerSheet';
import { ToastHost } from './components/ui';
import { ChatScreen } from './screens/ChatScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { FeedScreen } from './screens/FeedScreen';
import { IdeasScreen } from './screens/IdeasScreen';
import { GoalsScreen } from './screens/GoalsScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { TimelineScreen } from './screens/TimelineScreen';
import { RemindersScreen } from './screens/RemindersScreen';
import { InboxScreen } from './screens/InboxScreen';
import { MemoryScreen } from './screens/MemoryScreen';
import { SkillsScreen } from './screens/SkillsScreen';
import { BudgetScreen } from './screens/BudgetScreen';
import { useAppStore, applyTheme } from './store/store';
import { preloadAvatar, preloadPickerIdles } from './avatar/avatarChars';
import * as api from './api';

export function App() {
  const [route, go] = useHashRoute();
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
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { useAppStore.getState().setStatusOpen(false); useAppStore.getState().setDrawerOpen(false); } };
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
    case 'feed': screen = <FeedScreen />; break;
    case 'ideas': screen = <IdeasScreen />; break;
    case 'goals': screen = <GoalsScreen />; break;
    case 'library': screen = <LibraryScreen />; break;
    case 'timeline': screen = <TimelineScreen />; break;
    case 'reminders': screen = <RemindersScreen />; break;
    case 'inbox': screen = <InboxScreen />; break;
    case 'memory': screen = <MemoryScreen />; break;
    case 'skills': screen = <SkillsScreen />; break;
    case 'settings': screen = <SettingsScreen />; break;
    case 'budget': screen = <BudgetScreen />; break;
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
      <ToastHost />
    </div>
  );
}
