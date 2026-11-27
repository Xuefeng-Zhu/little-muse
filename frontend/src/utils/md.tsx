import React from 'react';

function esc(s: string): string {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c] ?? c);
}
// Wrap bare URLs in anchors (never inside an href/parens attribute).
function linkifyBareUrls(t: string): string {
  return t.replace(/(^|[\s>(])((?:https?:\/\/)[^\s<)"']+)/g, (m, pre: string, url: string) => {
    if (pre === '(') return m;
    return `${pre}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });
}
// Minimal safe markdown matching old md(): escape then code/bold/links/lists.
// All links open in a new tab; bare URLs are clickable too.
export function mdToHtml(text: string): string {
  let t = esc(text);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  t = linkifyBareUrls(t);
  const paras = t.split(/\n{2,}/).map((p) => {
    if (/^(\s*[-*] )/m.test(p)) {
      const items = p.split('\n').filter((l) => l.trim()).map((l) => '<li>' + l.replace(/^\s*[-*]\s*/, '') + '</li>').join('');
      return '<ul>' + items + '</ul>';
    }
    return '<p>' + p.replace(/\n/g, '<br>') + '</p>';
  });
  return paras.join('');
}
export function Md({ text }: { text: string }) {
  const html = React.useMemo(() => mdToHtml(text || '...'), [text]);
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}
export function timeOf(tsSeconds: number): string {
  return new Date(tsSeconds * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
