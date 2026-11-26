// SVG characters ported from littlemuse/static/avatar.js (no code copied verbatim beyond data).
export const AVATAR_COLORS = ['#FFF3D6', '#FFC4D6', '#A8E6CF', '#A8D8EA', '#D5B8E8', '#FFD9B3'];
export const AVATAR_CHARS = [
  { id: 'boone', label: 'Boone' },
  { id: 'cactus', label: 'Cactus' },
  { id: 'dino', label: 'Dino' },
  { id: 'cat', label: 'Cat' },
  { id: 'bot', label: 'Bot' },
  { id: 'cloud', label: 'Cloud' },
];
export const BOONE_FRAMES = ['idle', 'thinking', 'working', 'happy'] as const;
export const AVATAR_OUTLINE = '#2B2926';
export function booneSrc(state: string, w: number): string {
  return `/static/avatars/boone-${state}-${w}.webp`;
}
const FACE_FILL: Record<string, string> = { cactus: '#FFDDBB', dino: '#BFF0E4', cat: '#FFF3D6', bot: '#3E4756', cloud: '#FFC9A3' };
const FACE_R: Record<string, number> = { cactus: 22, dino: 24, cat: 24, bot: 19, cloud: 24 };

export const AVATAR_BODY: Record<string, string> = {
  cactus: `<g class="av-body"><rect x="43" y="32" width="34" height="68" rx="17" fill="#7DC8A2" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><rect x="31" y="58" width="12" height="26" rx="6" fill="#7DC8A2" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><rect x="77" y="58" width="12" height="26" rx="6" fill="#7DC8A2" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><path d="M35 102 L85 102 L81 118 L39 118 Z" fill="#D98867" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/></g>`,
  dino: `<g class="av-body"><path d="M14 118 L14 102 Q14 76 60 76 Q106 76 106 102 L106 118 Z" fill="#5FC9BE" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="60" cy="103" rx="17" ry="11" fill="#EAF7F2" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/></g>`,
  cat: `<g class="av-body"><ellipse cx="60" cy="98" rx="42" ry="22" fill="#F2A85C" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><path d="M31 46 L40 66 L53 50 Z" fill="#F2A85C" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/><path d="M89 46 L80 66 L67 50 Z" fill="#F2A85C" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/></g>`,
  bot: `<g class="av-body"><rect x="31" y="58" width="58" height="54" rx="16" fill="#EFE9DC" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/></g>`,
  cloud: `<g class="av-body"><path d="M28 108 Q14 108 14 94 Q14 80 30 78 Q32 60 51 58 Q61 43 78 50 Q95 56 93 74 Q107 76 107 89 Q107 102 94 108 Z" fill="#FFFFFF" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/></g>`,
};
const HOOD: Record<string, string> = {
  cactus: `<g class="av-hood"><circle cx="60" cy="24" r="8" fill="var(--avatar-accent,#FFF3D6)" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><circle cx="60" cy="24" r="3.5" fill="#FF9E9E"/></g>`,
  dino: `<g class="av-hood"><path d="M37 30 L45 14 L51 29 Z" fill="var(--avatar-accent,#FFF3D6)" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/><path d="M53 28 L60 12 L67 28 Z" fill="var(--avatar-accent,#FFF3D6)" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/><path d="M68 30 L75 14 L82 30 Z" fill="var(--avatar-accent,#FFF3D6)" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/></g>`,
  cat: `<g class="av-hood"><path d="M35 48 L43 65 L52 51 Z" fill="var(--avatar-accent,#FFF3D6)" opacity=".95"/><path d="M85 48 L77 65 L68 51 Z" fill="var(--avatar-accent,#FFF3D6)" opacity=".95"/></g>`,
  bot: `<g class="av-hood"><rect x="58" y="28" width="4" height="14" rx="2" fill="#8E9AAD" stroke="${AVATAR_OUTLINE}" stroke-width="2"/><circle cx="60" cy="22" r="6" fill="var(--avatar-accent,#FFF3D6)" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/></g>`,
  cloud: `<g class="av-hood"><path d="M42 46 Q48 32 63 36 Q76 39 74 50 Q61 46 42 46Z" fill="var(--avatar-accent,#FFF3D6)" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linejoin="round" opacity=".95"/></g>`,
};

export function avatarSvgInner(character: string): string {
  const c = character !== 'boone' && AVATAR_BODY[character] ? character : 'cactus';
  const eyesClosed = `<g class="av-eyes-closed"><path d="M44 62 Q50 68 56 62" fill="none" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linecap="round"/><path d="M64 62 Q70 68 76 62" fill="none" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linecap="round"/></g>`;
  const eyesOpen = `<g class="av-eyes-open"><g class="av-pupils"><circle cx="50" cy="63" r="3.6" fill="${AVATAR_OUTLINE}"/><circle cx="70" cy="63" r="3.6" fill="${AVATAR_OUTLINE}"/></g></g>`;
  const mouth = `<g class="av-mouth-smile"><path d="M55 75 Q60 80 65 75" fill="none" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linecap="round"/></g><g class="av-mouth-open"><ellipse cx="60" cy="77" rx="7" ry="6" fill="#7A3B2E"/><path d="M53 75 Q60 80 67 75" fill="none" stroke="${AVATAR_OUTLINE}" stroke-width="2.5" stroke-linecap="round"/></g>`;
  const cheeks = `<g class="av-cheeks"><ellipse cx="42" cy="71" rx="5.5" ry="4.5" fill="#FF9E9E"/><ellipse cx="78" cy="71" rx="5.5" ry="4.5" fill="#FF9E9E"/></g>`;
  const laptop = `<g class="av-laptop"><rect x="37" y="83" width="46" height="27" rx="5" fill="#8E9AAD" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><rect x="41" y="77" width="38" height="23" rx="4" fill="#3E4756" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/><rect x="45" y="81" width="30" height="15" rx="2" fill="#C9DCF0"/><g class="av-keys"><rect x="45" y="103" width="5.5" height="3" rx="1.5" fill="#E9EEF4"/><rect x="55" y="103" width="5.5" height="3" rx="1.5" fill="#E9EEF4"/><rect x="65" y="103" width="5.5" height="3" rx="1.5" fill="#E9EEF4"/></g></g>`;
  const zzz = `<g class="av-zzz"><text x="84" y="30" font-size="13" font-weight="700" fill="#8A8A92">z</text><text x="94" y="19" font-size="16" font-weight="700" fill="#8A8A92">Z</text></g><g class="av-dots"><rect x="76" y="12" width="34" height="18" rx="9" fill="#FFFFFF" stroke="#E5E5EA"/><circle cx="85" cy="21" r="3" fill="#8A8A92"/><circle cx="93" cy="21" r="3" fill="#8A8A92"/><circle cx="101" cy="21" r="3" fill="#8A8A92"/></g>`;
  return (AVATAR_BODY[c] ?? '') + (HOOD[c] ?? '') +
    `<g class="av-face"><circle cx="60" cy="60" r="${FACE_R[c] ?? 22}" fill="${FACE_FILL[c] ?? '#FFDDBB'}" stroke="${AVATAR_OUTLINE}" stroke-width="2.5"/></g>` +
    eyesClosed + eyesOpen + cheeks + mouth + zzz + laptop;
}
