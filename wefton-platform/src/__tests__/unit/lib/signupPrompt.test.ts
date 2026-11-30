// ============================================================
// Wefton Copper — When the gentle "Join our family" prompt may show (MRD-01)
// ============================================================
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHiddenPath, parsePromptMemory, PROMPT_KEY, readPromptMemory, shouldShowPrompt, writePromptMemory } from '@/lib/signupPrompt';
import { fakeBrowser } from '../helpers/fakeBrowser';

const NOW = new Date('2026-12-01T05:00:00Z');
const DAY = 24 * 3600_000;
const show = (o: Partial<Parameters<typeof shouldShowPrompt>[0]> = {}) =>
  shouldShowPrompt({ pathname: '/', consentAnswered: true, memory: {}, now: NOW, ...o });

afterEach(() => vi.unstubAllGlobals());

describe('shouldShowPrompt', () => {
  it('shows to a new visitor who has answered the cookie question', () => {
    expect(show()).toBe(true);
    expect(show({ pathname: '/men' })).toBe(true);
  });

  it('waits until the cookie question is answered', () => {
    expect(show({ consentAnswered: false })).toBe(false);
  });

  it('never shows to someone who has joined', () => {
    expect(show({ memory: { joined: true } })).toBe(false);
  });

  it('stays away for 30 days after it was seen', () => {
    expect(show({ memory: { seenAt: new Date(NOW.getTime() - 29 * DAY).toISOString() } })).toBe(false);
    expect(show({ memory: { seenAt: new Date(NOW.getTime() - 31 * DAY).toISOString() } })).toBe(true);
  });

  it('never covers checkout, account, staff or policy pages', () => {
    for (const p of ['/checkout', '/cart', '/account', '/account/orders', '/admin', '/cookies', '/privacy', '/check-product', '/welcomeuser/ABC']) {
      expect(isHiddenPath(p)).toBe(true);
      expect(show({ pathname: p })).toBe(false);
    }
    expect(isHiddenPath('/accountability')).toBe(false);
  });
});

describe('prompt memory', () => {
  it('reads only known fields and survives junk', () => {
    expect(parsePromptMemory(null)).toEqual({});
    expect(parsePromptMemory('not json')).toEqual({});
    expect(parsePromptMemory('{"seenAt":"2026-11-01","joined":true,"x":1}')).toEqual({ seenAt: '2026-11-01', joined: true });
    expect(parsePromptMemory('{"joined":"yes"}')).toEqual({});
  });

  it('remembers and merges, and does not crash when storage is blocked', () => {
    const b = fakeBrowser();
    writePromptMemory({ seenAt: NOW.toISOString() });
    writePromptMemory({ joined: true });
    expect(JSON.parse(b.window.localStorage.getItem(PROMPT_KEY) ?? '')).toEqual({ seenAt: NOW.toISOString(), joined: true });
    expect(readPromptMemory()).toEqual({ seenAt: NOW.toISOString(), joined: true });
    b.window.localStorage.throwOnAccess = true;
    expect(() => writePromptMemory({ joined: true })).not.toThrow();
    expect(readPromptMemory()).toEqual({});
  });

  it('is empty on the server', () => {
    expect(readPromptMemory()).toEqual({});
    expect(() => writePromptMemory({ joined: true })).not.toThrow();
  });
});
