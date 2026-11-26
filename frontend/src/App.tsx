import React from 'react';
import { Sidebar, useHashRoute } from './components/Sidebar';
import { Header } from './components/Header';
import { StatusSheet } from './components/StatusSheet';
import { AvatarPickerSheet } from './avatar/AvatarPickerSheet';
import { ToastHost } from './components/ui';
import { ChatScreen } from './screens/ChatScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ComingSoon } from './screens/ComingSoon';
import { useAppStore, applyTheme } from './store/store';
import { preloadBoone } from './avatar/Avatar';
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
  React.useEffect(() => { preloadBoone(); }, []);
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
    return () => { clearInterval(t); clearInterval(clock); document.removeEventListener('keydown', onKey); };
  }, [refreshAll, setHealth, setProfile, setNow, setErr]);

  return (
    <div className="app-shell">
      <a className="skip" href="#chat-input">Skip to chat</a>
      <Sidebar route={route} onNavigate={go} />
      <main className="content">
        <Header onOpenStatus={() => setStatusOpen(true)} />
        <div className={`banner${banner ? ' show' : ''}`} role="status">{banner ?? ''}</div>
        {err && <div className="err" role="alert">{err} <button className="link-btn" onClick={() => setErr(null)}>Dismiss</button></div>}
        {route === 'chat' ? <ChatScreen /> : route === 'settings' ? <SettingsScreen /> :
          <ComingSoon route={route} />}
      </main>
      <StatusSheet />
      <AvatarPickerSheet />
      <ToastHost />
    </div>
  );
}
