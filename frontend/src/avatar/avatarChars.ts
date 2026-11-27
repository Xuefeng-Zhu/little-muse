// Illustrated characters: every built-in renders the same five stacked
// frames from littlemuse/static/avatars/{character}-{frame}-{128,384}.webp.
// Frames have fixed colors, so there is no color tint.
export const AVATAR_CHARS = [
  { id: 'boone', label: 'Boone' },
  { id: 'cactus', label: 'Cactus' },
  { id: 'dino', label: 'Dino' },
  { id: 'cat', label: 'Cat' },
  { id: 'bot', label: 'Bot' },
  { id: 'cloud', label: 'Cloud' },
] as const;

export type AvatarCharId = (typeof AVATAR_CHARS)[number]['id'];

export const AVATAR_FRAMES = ['idle', 'thinking', 'working', 'happy', 'talk'] as const;
export type AvatarFrame = (typeof AVATAR_FRAMES)[number];

// Back-compat aliases for the Boone-only name used previously.
export const BOONE_FRAMES = AVATAR_FRAMES;

export function avatarSrc(character: string, state: string, w: number): string {
  return `/static/avatars/${character}-${state}-${w}.webp`;
}

export function avatarSrcSet(character: string, state: string): string {
  return `${avatarSrc(character, state, 128)} 128w, ${avatarSrc(character, state, 384)} 384w`;
}

export function booneSrc(state: string, w: number): string {
  return avatarSrc('boone', state, w);
}

function preloadOne(character: string, state: string): void {
  if (typeof Image === 'undefined') return;
  [128, 384].forEach((w) => {
    const im = new Image();
    im.src = avatarSrc(character, state, w);
  });
}

/** Preload the four frames of the selected character only. */
export function preloadAvatar(character: string): void {
  AVATAR_FRAMES.forEach((f) => preloadOne(character, f));
}

/** Preload just the idle frame of every character (picker thumbnails). */
export function preloadPickerIdles(): void {
  AVATAR_CHARS.forEach((c) => preloadOne(c.id, 'idle'));
}

export function preloadBoone(): void {
  preloadAvatar('boone');
}
