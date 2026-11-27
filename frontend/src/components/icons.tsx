import React from 'react';

/* One icon family: 24px grid, 1.75px stroke, round caps, 20px default. */

type IconProps = { size?: number; className?: string };

function Base({ size = 20, className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

export function IconCopy(p: IconProps) {
  return <Base {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></Base>;
}
export function IconThumbUp(p: IconProps) {
  return <Base {...p}><path d="M7 10v12H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1h3Zm0 0 4-7c1.5 0 2.5 1.2 2.3 2.7L12.6 9H19a2 2 0 0 1 2 2.4l-1 7.5A2 2 0 0 1 18 21H7" /></Base>;
}
export function IconThumbDown(p: IconProps) {
  return <Base {...p}><path d="M17 14V2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3Zm0 0-4 7c-1.5 0-2.5-1.2-2.3-2.7l.7-3.3H5a2 2 0 0 1-2-2.4l1-7.5A2 2 0 0 1 6 3h11" /></Base>;
}
export function IconRetry(p: IconProps) {
  return <Base {...p}><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" /><path d="M3 3v5h5" /></Base>;
}
export function IconEdit(p: IconProps) {
  return <Base {...p}><path d="M17 3.5 20.5 7 8 19.5 4 20l.5-4L17 3.5Z" /></Base>;
}
export function IconDownload(p: IconProps) {
  return <Base {...p}><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M4 19h16" /></Base>;
}
export function IconUpload(p: IconProps) {
  return <Base {...p}><path d="M12 15V4m0 0-4.5 4.5M12 4l4.5 4.5M4 19h16" /></Base>;
}
export function IconShare(p: IconProps) {
  return <Base {...p}><path d="M12 15V4m0 0-4 4m4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" /></Base>;
}
export function IconClose(p: IconProps) {
  return <Base {...p}><path d="M6 6l12 12M18 6 6 18" /></Base>;
}
export function IconCheck(p: IconProps) {
  return <Base {...p}><path d="m5 13 4.5 4.5L19 8" /></Base>;
}
export function IconChevronRight(p: IconProps) {
  return <Base {...p}><path d="m9 6 6 6-6 6" /></Base>;
}
export function IconExternal(p: IconProps) {
  return <Base {...p}><path d="M14 4h6v6m0-6-9 9M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" /></Base>;
}
export function IconChat(p: IconProps) {
  return <Base {...p}><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.8-.3-4-1L3 20l1-5.5A8.5 8.5 0 1 1 21 11.5Z" /></Base>;
}
export function IconPlus(p: IconProps) {
  return <Base {...p}><path d="M12 5v14M5 12h14" /></Base>;
}
export function IconRefresh(p: IconProps) {
  return <Base {...p}><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8" /><path d="M21 3v5h-5" /></Base>;
}
export function IconMic(p: IconProps) {
  return <Base {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></Base>;
}
export function IconPaperclip(p: IconProps) {
  return <Base {...p}><path d="m21 12.5-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L13 5a3.7 3.7 0 0 1 5.2 5.2l-8.2 8.2a1.8 1.8 0 0 1-2.6-2.6L15 8.2" /></Base>;
}
export function IconArrowUp(p: IconProps) {
  return <Base {...p}><path d="M12 19V5m0 0-6 6m6-6 6 6" /></Base>;
}
export function IconPhone(p: IconProps) {
  return <Base {...p}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.8.4 1.6.6 2.3a2 2 0 0 1-.4 2.1L8.1 9.3a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.4c.7.2 1.5.5 2.3.6a2 2 0 0 1 1.7 2.1Z" /></Base>;
}
export function IconTrash(p: IconProps) {
  return <Base {...p}><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13.5a1 1 0 0 0 1 .5h9a1 1 0 0 0 1-.5L18.5 7M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" /></Base>;
}
export function IconFile(p: IconProps) {
  return <Base {...p}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /></Base>;
}
/* Decorative set for Ideas starter cards (same stroke/size). */
export function IconCake(p: IconProps) {
  return <Base {...p}><path d="M4 21h16M5 21v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6M9 9V7m3 2V7m3 2V7" /><path d="M12 5.5a1.5 1.5 0 0 0 0-3 1.5 1.5 0 0 0 0 3ZM7.5 13h9" /></Base>;
}
export function IconReceipt(p: IconProps) {
  return <Base {...p}><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21V3Z" /><path d="M9 8h6M9 12h6" /></Base>;
}
export function IconCalendar(p: IconProps) {
  return <Base {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></Base>;
}
export function IconMeal(p: IconProps) {
  return <Base {...p}><path d="M4 3v7M7 3v7M4 10h3M5.5 10v11M18 3c-2 0-3 2.5-3 6 0 2.5 1 4 3 4v8M18 3v10" /></Base>;
}
export function IconPlane(p: IconProps) {
  return <Base {...p}><path d="M10.5 13.5 3 11l1.5-1.5L10 11l3.5-6.5C14.5 3 16 2.5 17 3c1.5 1 .5 3-1 5l-6.5 3.5-1 2Z" /><path d="M10.5 13.5 12 18l3-1.5M10.5 13.5 7 16.5" /></Base>;
}
export function IconHome(p: IconProps) {
  return <Base {...p}><path d="m3 10.5 9-8 9 8V21a1 1 0 0 1-1 1h-4.5v-6h-7v6H4a1 1 0 0 1-1-1Z" /></Base>;
}
export function IconGift(p: IconProps) {
  return <Base {...p}><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13M12 8s-4.5.1-5.5-2C5.7 4.3 7 3 8.5 3 10.3 3 12 5.2 12 8Zm0 0s4.5.1 5.5-2C18.3 4.3 17 3 15.5 3 13.7 3 12 5.2 12 8Z" /></Base>;
}
export function IconMoney(p: IconProps) {
  return <Base {...p}><circle cx="12" cy="12" r="9" /><path d="M12 6.5v11M15 8.7c-.6-.8-1.7-1.2-3-1.2-2 0-3.2 1-3.2 2.3 0 3 6.2 1.5 6.2 4.4 0 1.3-1.3 2.3-3 2.3-1.4 0-2.6-.6-3.2-1.5" /></Base>;
}
export function IconBook(p: IconProps) {
  return <Base {...p}><path d="M4 19.5V6a2 2 0 0 1 2-2h13v13H6a2 2 0 0 0-2 2Zm0 0A2 2 0 0 0 6 21h13v-4" /></Base>;
}
export function IconMoon(p: IconProps) {
  return <Base {...p}><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" /></Base>;
}
export function IconActivity(p: IconProps) {
  return <Base {...p}><path d="M3 12h4l3 8 4-16 3 8h4" /></Base>;
}
export function IconSearch(p: IconProps) {
  return <Base {...p}><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.3-4.3" /></Base>;
}
export function IconBell(p: IconProps) {
  return <Base {...p}><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6M10 20a2 2 0 0 0 4 0" /></Base>;
}

/* 36px circle action button: hover/pressed states, tooltip, aria-label,
   and a filled blue state when pressed (e.g. a selected thumb). */
export function IconButton(props: {
  label: string;
  onClick?: () => void | Promise<void>;
  pressed?: boolean;
  disabled?: boolean;
  testId?: string;
  children: React.ReactNode;
}) {
  const { label, onClick, pressed, disabled, testId, children } = props;
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      title={label}
      aria-pressed={pressed == null ? undefined : pressed}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick ? () => void onClick() : undefined}
    >
      {children}
    </button>
  );
}
