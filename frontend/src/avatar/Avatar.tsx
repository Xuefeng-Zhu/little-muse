import { useAppStore } from '../store/store';
import { AVATAR_FRAMES, avatarSrc, avatarSrcSet } from './avatarChars';

const STATE_LABEL: Record<string, string> = {
  idle: 'idle',
  thinking: 'thinking',
  working: 'working',
  happy: 'happy',
  'needs-you': 'needs you',
  talk: 'talking',
};

export function Avatar({ size = 'md', state = null, idleLong = false, scale = null }: { size?: 'sm' | 'md' | 'lg' | 'xl'; state?: string | null; idleLong?: boolean; scale?: number | null }) {
  const profile = useAppStore((s) => s.profile);
  const storeState = useAppStore((s) => s.avatarState());
  const voiceMouth = useAppStore((s) => s.voiceMouth);
  const st = state ?? voiceMouth ?? storeState;
  const holder = size === 'sm' ? 'avatar-holder-sm' : size === 'lg' ? 'avatar-holder-lg' : size === 'xl' ? 'avatar-holder-xl' : 'avatar-holder';
  const showBadge = st === 'needs-you';
  const name = profile.name || 'Little Muse';
  const label = `${name}, ${STATE_LABEL[st] ?? st}`;
  const cls = `js-avatar ${holder}`;
  if (profile.kind === 'photo' && profile.photo) {
    return (
      <span className={cls}>
        <span className={`av-photo${idleLong ? ' idle-long' : ''}`} data-state={st} data-testid="avatar-photo" role="img" aria-label={label}>
          <img className="av-img" src={profile.photo} alt="" draggable={false} />
          <span className="av-orbit" aria-hidden="true" />
        </span>
        <span className="av-badge" hidden={!showBadge} data-testid="avatar-badge" />
      </span>
    );
  }
  const character = profile.character || 'boone';
  return (
    <span className={cls}>
      <span className={`av-illus-wrap${idleLong ? ' idle-long' : ''}`} data-state={st} data-testid="avatar-illus" role="img" aria-label={label}>
        <span className="av-illus" style={scale != null && scale !== 1 ? { transform: `scale(${scale})`, transformOrigin: '50% 100%' } : undefined}>
          {AVATAR_FRAMES.map((f) => (
            <img key={f} className={`av-frame av-frame-${f}`} data-frame={f} data-testid={f === 'talk' || f === 'thinking' ? (f === 'talk' ? 'avatar-frame-talk' : 'avatar-frame-thinking') : undefined} src={avatarSrc(character, f, 128)} srcSet={avatarSrcSet(character, f)} sizes="128px" alt="" draggable={false} />
          ))}
          <span className="av-glow" aria-hidden="true" />
          <span className="av-bubble" aria-hidden="true"><i /><i /><i /></span>
          <span className="av-z" aria-hidden="true">z</span>
        </span>
      </span>
      <span className="av-badge" hidden={!showBadge} data-testid="avatar-badge" />
    </span>
  );
}

export function CharIdleImg({ character, label }: { character: string; label: string }) {
  void label;
  return <img className="av-pick-img" src={avatarSrc(character, 'idle', 128)} srcSet={avatarSrcSet(character, 'idle')} sizes="96px" alt="" draggable={false} data-testid={`pick-${character}`} />;
}

// Back-compat: Boone-only name used by older picker code.
export function BooneIdleImg({ label }: { label: string }) {
  return <CharIdleImg character="boone" label={label} />;
}
