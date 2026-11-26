import React from 'react';
import { useAppStore } from '../store/store';
import { BOONE_FRAMES, avatarSvgInner, booneSrc } from './avatarChars';

export function preloadBoone(): void {
  if (typeof Image === 'undefined') return;
  BOONE_FRAMES.forEach((f) => { [128, 384].forEach((w) => { const im = new Image(); im.src = booneSrc(f, w); }); });
}

export function Avatar({ size = 'md', state = null, idleLong = false }: { size?: 'sm' | 'md' | 'lg' | 'xl'; state?: string | null; idleLong?: boolean }) {
  const profile = useAppStore((s) => s.profile);
  const storeState = useAppStore((s) => s.avatarState());
  const st = state ?? storeState;
  const holder = size === 'sm' ? 'avatar-holder-sm' : size === 'lg' ? 'avatar-holder-lg' : size === 'xl' ? 'avatar-holder-xl' : 'avatar-holder';
  const showBadge = st === 'needs-you';
  const cls = `js-avatar ${holder}`;
  if (profile.kind === 'photo' && profile.photo) {
    return (
      <span className={cls} aria-label="Avatar">
        <span className={`av-photo${idleLong ? ' idle-long' : ''}`} data-state={st} data-testid="avatar-photo">
          <img className="av-img" src={profile.photo} alt={profile.name || 'Avatar'} />
          <span className="av-orbit" aria-hidden="true" />
        </span>
        <span className="av-badge" hidden={!showBadge} data-testid="avatar-badge" />
      </span>
    );
  }
  if ((profile.character || 'boone') === 'boone') {
    return (
      <span className={cls} aria-label="Avatar">
        <span className={`av-boone-wrap${idleLong ? ' idle-long' : ''}`} data-state={st} data-testid="avatar-boone">
          <span className="av-boone" role="img" aria-label={`${profile.name || 'Little Muse'} avatar`}>
            {BOONE_FRAMES.map((f) => (
              <img key={f} className={`av-frame av-frame-${f}`} data-frame={f} src={booneSrc(f, 128)} srcSet={`${booneSrc(f, 128)} 128w, ${booneSrc(f, 384)} 384w`} sizes="128px" alt="" draggable={false} />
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
  return (
    <span className={cls} aria-label="Avatar">
      <span className={`av-svg-wrap${idleLong ? ' idle-long' : ''}`} data-state={st} data-testid="avatar-svg" style={{ '--avatar-accent': profile.color || '#FFF3D6' } as React.CSSProperties}>
        <svg viewBox="0 0 120 120" className="av-svg" role="img" aria-label={`Avatar ${profile.character}`} dangerouslySetInnerHTML={{ __html: avatarSvgInner(profile.character) }} />
      </span>
      <span className="av-badge" hidden={!showBadge} data-testid="avatar-badge" />
    </span>
  );
}

export function BooneIdleImg({ label }: { label: string }) {
  return <img className="av-pick-img" src={booneSrc('idle', 128)} srcSet={`${booneSrc('idle', 128)} 128w, ${booneSrc('idle', 384)} 384w`} sizes="72px" alt={label || 'Boone'} draggable={false} />;
}
export function CharSvg({ character }: { character: string }) {
  return <svg viewBox="0 0 120 120" className="av-svg" role="img" aria-label={`Avatar ${character}`} dangerouslySetInnerHTML={{ __html: avatarSvgInner(character) }} />;
}
