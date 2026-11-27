import { PageHeader, SegmentedControl } from '../components/ui';
import { useAppStore } from '../store/store';
import { FeedScreen } from './FeedScreen';
import { IdeasScreen } from './IdeasScreen';

export function DiscoverScreen() {
  const tab = useAppStore((s) => s.discoverTab);
  const setTab = useAppStore((s) => s.setDiscoverTab);
  const onChange = (v: string) => {
    const next = v === 'ideas' ? 'ideas' : 'feed';
    setTab(next);
    window.location.hash = next === 'ideas' ? '#/discover/ideas' : '#/discover/feed';
  };
  return (
    <div className="page-scroll">
      <PageHeader title="Discover" subtitle={tab === 'feed' ? 'Today’s digest' : 'Suggestions based on what I know'} />
      <SegmentedControl label="Discover sections" value={tab} onChange={onChange} panelId="discover-panel" options={[
        { value: 'feed', label: 'Feed', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10" /></svg> },
        { value: 'ideas', label: 'Ideas', icon: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 18h6M10 22h4M8.5 14a5.5 5.5 0 0 1 7 0l.5 4H8l.5-4ZM12 2.5a5.5 5.5 0 0 1 5.5 5.5c0 2-1.3 3.4-2.5 4.5H9C7.7 11.4 6.5 10 6.5 8A5.5 5.5 0 0 1 12 2.5Z" /></svg> },
      ]} />
      <div role="tabpanel" id="discover-panel" aria-label={tab === 'feed' ? 'Feed' : 'Ideas'}>
        {tab === 'feed' ? <FeedScreen bare /> : <IdeasScreen bare />}
      </div>
    </div>
  );
}
