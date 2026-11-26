import React from 'react';
import { Sheet } from '../components/ui';
import { useAppStore } from '../store/store';
import * as api from '../api';
import { AVATAR_CHARS, AVATAR_FRAMES, avatarSrc, avatarSrcSet } from './avatarChars';
import { CharIdleImg } from './Avatar';

const PREVIEW_STATES: string[] = ['idle', 'thinking', 'working', 'happy'];

export function AvatarPickerSheet() {
  const open = useAppStore((s) => s.avatarPickerOpen);
  const setOpen = useAppStore((s) => s.setAvatarPickerOpen);
  const profile = useAppStore((s) => s.profile);
  const setProfile = useAppStore((s) => s.setProfile);
  const pushToast = useAppStore((s) => s.pushToast);
  const [char, setChar] = React.useState(profile.character || 'boone');
  const [kind, setKind] = React.useState<'svg' | 'photo'>(profile.kind || 'svg');
  const [name, setName] = React.useState(profile.name || 'Little Muse');
  const [previewIdx, setPreviewIdx] = React.useState(0);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const tileRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  React.useEffect(() => {
    if (open) {
      setChar(profile.character || 'boone');
      setKind(profile.kind || 'svg');
      setName(profile.name || 'Little Muse');
      setPreviewIdx(0);
    }
  }, [open, profile]);

  React.useEffect(() => {
    if (!open) return;
    const t = setInterval(() => {
      setPreviewIdx((i) => (i + 1) % PREVIEW_STATES.length);
    }, 1200);
    return () => clearInterval(t);
  }, [open, char]);

  const save = async () => {
    try {
      const updated = await api.updateAvatar({ character: char, name, kind });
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

  const tiles = [
    ...AVATAR_CHARS.map((c) => ({ id: c.id, label: c.label })),
    { id: 'photo-tile', label: 'Your photo' },
  ];
  const previewState = PREVIEW_STATES[previewIdx] ?? 'idle';

  const onTileKey = (e: React.KeyboardEvent, idx: number) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % tiles.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tiles.length) % tiles.length;
    else if (e.key === 'ArrowDown') next = Math.min(tiles.length - 1, idx + 3);
    else if (e.key === 'ArrowUp') next = Math.max(0, idx - 3);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tiles.length - 1;
    if (next != null) {
      e.preventDefault();
      tileRefs.current[next]?.focus();
      const t = tiles[next];
      if (t?.id === 'photo-tile') fileRef.current?.click();
      else if (t) {
        setChar(t.id);
        setKind('svg');
      }
    }
  };

  return (
    <Sheet open={open} onClose={() => setOpen(false)} label="Choose avatar">
      <div className="status-head">
        <h2 style={{ margin: 0, fontSize: 18 }}>Avatar</h2>
        <button className="icon-btn status-circle-btn" onClick={() => setOpen(false)} aria-label="Close avatar picker" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </div>
      <div className="small" id="av-preview-label">Preview</div>
      <div className="av-preview" aria-hidden="true">
        {kind === 'photo' && profile.photo ? (
          <span className="av-photo" data-state={previewState}><img className="av-img" src={profile.photo} alt="" draggable={false} /><span className="av-orbit" aria-hidden="true" /></span>
        ) : (
          <span className="av-illus-wrap" data-state={previewState} data-testid="avatar-preview">
            <span className="av-illus">
              {AVATAR_FRAMES.map((f) => (
                <img key={f} className={`av-frame av-frame-${f}`} data-frame={f} src={avatarSrc(char, f, 128)} srcSet={avatarSrcSet(char, f)} sizes="96px" alt="" draggable={false} />
              ))}
              <span className="av-glow" aria-hidden="true" />
              <span className="av-bubble" aria-hidden="true"><i /><i /><i /></span>
              <span className="av-z" aria-hidden="true">z</span>
            </span>
          </span>
        )}
      </div>
      <div className="av-char-grid" role="radiogroup" aria-label="Character" aria-describedby="av-preview-label">
        {AVATAR_CHARS.map((c, idx) => {
          const sel = char === c.id && kind === 'svg';
          return (
            <button
              key={c.id}
              ref={(el) => { tileRefs.current[idx] = el; }}
              type="button"
              role="radio"
              aria-checked={sel}
              tabIndex={sel ? 0 : -1}
              className={`av-pick${sel ? ' sel' : ''}`}
              onClick={() => { setChar(c.id); setKind('svg'); }}
              onKeyDown={(e) => onTileKey(e, idx)}
            >
              <span className="av-pick-svg">
                <CharIdleImg character={c.id} label={c.label} />
              </span>
              <span>{c.label}</span>
            </button>
          );
        })}
        <button
          ref={(el) => { tileRefs.current[6] = el; }}
          type="button"
          role="radio"
          aria-checked={kind === 'photo'}
          tabIndex={kind === 'photo' ? 0 : -1}
          className={`av-pick${kind === 'photo' ? ' sel' : ''}`}
          onClick={() => fileRef.current?.click()}
          onKeyDown={(e) => onTileKey(e, 6)}
        >
          <span className="av-pick-svg photo-tile">
            {kind === 'photo' && profile.photo ? (
              <img className="av-pick-img" src={profile.photo} alt="" draggable={false} />
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            )}
          </span>
          <span>Your photo</span>
        </button>
      </div>
      <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp" aria-label="Upload photo" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
        <label className="form-label" htmlFor="av-name">Name</label>
        <input id="av-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" autoComplete="off" />
      </div>
      <div className="row">
        <button className="secondary" onClick={() => fileRef.current?.click()}>Upload photo</button>
        <button className="go" onClick={() => void save()}>Save</button>
      </div>
      <div className="small" style={{ marginTop: 8 }}>Photos: PNG/JPG/WebP, max 2 MB. They are downscaled to 256px and still animate.</div>
    </Sheet>
  );
}
