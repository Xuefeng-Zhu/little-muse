// Chat message actions, source chips, link behavior, and the Button/Icon
// primitives (fb31 polish pass).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Md } from '../src/utils/md';
import { Button } from '../src/components/ui';
import { IconButton, IconThumbUp } from '../src/components/icons';
import { App } from '../src/App';
import { useAppStore } from '../src/store/store';

const BUDGET = {
  spent: 0, hard_stop: 8, abs_cap: 10, remaining: 10, mode: 'full',
  readonly: false, terse: false, cache_hit_pct: 0, calls: 0,
  projected_days: null, today_spent: 0, daily_cap: 1, per_turn_cap: 0.01,
  provider: 'mock', model: 'mock', per_feature: {}, per_bucket: {},
};
const HEALTH = { ok: true, model: 'mock', provider: 'mock', provider_display: 'Mock', gateway_available: false, mode: 'full' };
const STATUS = { status: 'idle', text: 'Idle', streaming: false, background_running: false, approvals_waiting: 0 };
const AVATAR = { kind: 'svg', character: 'boone', color: '#FFF3D6', name: 'Little Muse', photo: null };

function installFetchMock() {
  const fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    let data: unknown = {};
    if (url.includes('/api/profile/avatar')) data = AVATAR;
    else if (url.includes('/api/budget')) data = BUDGET;
    else if (url.includes('/api/health')) data = HEALTH;
    else if (url.includes('/api/status')) data = STATUS;
    else if (url.includes('/api/chats/1')) data = {
      chat: { id: 1, name: 'Main', is_main: true, archived: false },
      messages: [
        { id: 1, role: 'user', content: 'Which store has it?', ts: 1700000000 },
        { id: 2, role: 'assistant', content: 'At Trader Joes downtown.\nSource: https://www.traderjoes.com/store\nSee https://example.com/page too', ts: 1700000060 },
      ],
    };
    else if (url.includes('/api/chats')) data = { chats: [] };
    else if (url.includes('/api/inbox')) data = { emails: [], outbox: [], approvals: [] };
    else if (url.includes('/api/voice/calls')) data = { calls: [] };
    else if (url.includes('/api/user-settings')) data = {};
    else if (url.includes('/api/dictation')) data = { whisper_available: false };
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('md links open in a new tab', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('markdown + bare links get target _blank', () => {
    const { container } = render(<Md text={'[docs](https://example.com/a) and bare https://example.com/b'} />);
    const links = container.querySelectorAll('a');
    expect(links.length).toBe(2);
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toContain('noopener');
    }
    expect(links[1]!.textContent).toBe('https://example.com/b');
  });
});

describe('Button + IconButton primitives', () => {
  it('Button renders variants with the right classes', () => {
    const { rerender } = render(<Button variant="primary">Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' }).className).toContain('btn-primary');
    rerender(<Button variant="destructive" size="sm">Delete</Button>);
    const b = screen.getByRole('button', { name: 'Delete' });
    expect(b.className).toContain('btn-destructive');
    expect(b.className).toContain('btn-sm');
  });

  it('IconButton is a 36px circle with aria-label + pressed state', () => {
    const { container } = render(<IconButton label="Good response" pressed onClick={() => {}}><IconThumbUp /></IconButton>);
    const btn = container.querySelector('button')!;
    expect(btn.getAttribute('aria-label')).toBe('Good response');
    expect(btn.getAttribute('title')).toBe('Good response');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('20');
    expect(svg.getAttribute('stroke-width')).toBe('1.75');
  });
});

describe('chat message actions + source chips', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useAppStore.setState({ toasts: [], err: null, banner: null });
    document.body.innerHTML = '';
  });

  it('renders actions under bot messages and a Source chip', async () => {
    installFetchMock();
    window.location.hash = '#/chat';
    useAppStore.setState({ currentChatId: 1 });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('chat-screen')).toBeDefined());
    await waitFor(() => {
      expect(document.querySelectorAll('[data-testid="msg-row"]').length).toBeGreaterThan(0);
    });
    // Bot message actions: copy, good, bad, retry
    expect(screen.getAllByLabelText('Copy message').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Good response').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Bad response').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Retry').length).toBeGreaterThan(0);
    // User message actions
    expect(screen.getByLabelText('Edit message')).toBeDefined();
    // Source chip: domain + new-tab link
    const chip = await screen.findByTestId('source-chips');
    const a = chip.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://www.traderjoes.com/store');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.textContent).toContain('traderjoes.com');
    // Bare URL in the reply body is clickable
    const bare = document.querySelector('.msg.bot a[href="https://example.com/page"]');
    expect(bare).not.toBeNull();
  });
});
