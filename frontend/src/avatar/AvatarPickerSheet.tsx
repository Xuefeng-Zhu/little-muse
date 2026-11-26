import React from 'react';
import { Sheet } from '../components/ui';
import { useAppStore } from '../store/store';
import * as api from '../api';
import { AVATAR_CHARS, AVATAR_COLORS } from './avatarChars';
import { BooneIdleImg, CharSvg } from './Avatar';

export function AvatarPickerSheet() {
  const open = useAppStore((s) => s.avatarPickerOpen);
  const setOpen = useAppStore((s) => s.setAvatarPickerOpen);
  const profile = useAppStore((s) => s.profile);
  const setProfile = useAppStore((s) => s.setProfile);
  const pushToast = useAppStore((s) => s.pushToast);
  const [char, setChar] = React.useState(profile.character || 'boone');
  const [color, setColor] = React.useState(profile.color || '#FFF3D6');
  const [kind, setKind] = React.useState<'svg' | 'photo'>(profile.kind || 'svg');
  const [name, setName] = React.useState(profile.name || 'Little Muse');
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) { setChar(profile.character || 'boone'); setColor(profile.color || '#FFF3D6'); setKind(profile.kind || 'svg'); setName(profile.name || 'Little Muse'); }
  }, [open, profile]);

  const save = async () => {
    try {
      const updated = await api.updateAvatar({ character: char, color, name, kind });
      setProfile(updated);
      pushToast('Avatar saved');
      setOpen(false);
    } catch { /* api error already surfaced */ }
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      const updated = await api.uploadAvatarPhoto(f);
      setProfile(updated);
      setKind('photo');
      pushToast('Photo uploaded');
    } catch { /* error shown by api layer */ }
  };
  const showSwatches = kind !== 'photo' && char !== 'boone';
  return (
    <Sheet open={open} onClose={() => setOpen(false)} label="Choose avatar">
      <div className="status-head">
        <h2 style={{ margin: 0, fontSize: 18 }}>Avatar</h2>
        <button className="icon-btn status-circle-btn" onClick={() => setOpen(false)} aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </div>
      <div className="av-char-grid" role="radiogroup" aria-label="Character">
        {AVATAR_CHARS.map((c) => {
          const sel = char === c.id && kind === 'svg';
          return (
            <button key={c.id} type="button" className={`av-pick${sel ? ' sel' : ''}`} aria-pressed={sel} onClick={() => { setChar(c.id); setKind('svg'); }}>
              <span className="av-pick-svg" style={c.id !== 'boone' ? { '--avatar-accent': color } as React.CSSProperties : undefined}>
                {c.id === 'boone' ? <BooneIdleImg label={c.label} /> : <CharSvg character={c.id} />}
              </span>
              <span>{c.label}</span>
            </button>
          );
        })}
      </div>
      {showSwatches && (
        <>
          <div className="small">Hood / accent color</div>
          <div className="av-colors" role="radiogroup" aria-label="Hood color">
            {AVATAR_COLORS.map((col) => (
              <button key={col} type="button" className={`av-color${color === col ? ' sel' : ''}`} style={{ background: col }} aria-label={`Hood color ${col}`} aria-pressed={color === col} onClick={() => setColor(col)} />
            ))}
          </div>
        </>
      )}
      <div className="small">Preview</div>
      <div className="av-preview">
        {kind === 'photo' && profile.photo ? (
          <span className="av-photo" data-state="idle"><img className="av-img" src={profile.photo} alt="Uploaded avatar" /><span className="av-orbit" aria-hidden="true" /></span>
        ) : char === 'boone' ? (
          <span className="av-boone-wrap" data-state="idle"><span className="av-boone"><img className="av-frame av-frame-idle" src="/static/avatars/boone-idle-128.webp" alt="" /><span className="av-glow" aria-hidden="true" /><span className="av-bubble" aria-hidden="true"><i /><i /><i /></span><span className="av-z" aria-hidden="true">z</span></span></span>
        ) : (
          <span className="av-svg-wrap" data-state="idle" style={{ '--avatar-accent': color } as React.CSSProperties}><CharSvg character={char} /></span>
        )}
      </div>
      <div className="row"><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Avatar name" /></div>
      <div className="row">
        <button className="secondary" onClick={() => fileRef.current?.click()}>Upload photo</button>
        <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp" hidden onChange={(e) => void upload(e.target.files?.[0])} />
        <button className="go" onClick={() => void save()}>Save</button>
      </div>
      <div className="small" style={{ marginTop: 8 }}>Photos: PNG/JPG/WebP, max 2 MB. They are downscaled to 256px and still animate.</div>
    </Sheet>
  );
}
