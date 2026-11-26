import { BigEmpty } from '../components/BigEmpty';

const TITLES: Record<string, string> = {
  home: 'Home', feed: 'Feed', ideas: 'Ideas', goals: 'Goals', library: 'Library',
  timeline: 'Timeline', reminders: 'Reminders', inbox: 'Inbox', memory: 'Memory',
  skills: 'Skills', budget: 'Budget', chat: 'Chat', settings: 'Settings',
};

export function ComingSoon({ route }: { route: string }) {
  return <BigEmpty title={TITLES[route] ?? route} />;
}
