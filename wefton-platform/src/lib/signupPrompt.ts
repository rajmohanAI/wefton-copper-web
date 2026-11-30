// ============================================================
// Wefton Copper — Gentle "Join our family" prompt rules (MRD-01)
// The prompt shows at most once every 30 days, never to someone who has
// joined, never before the cookie question is answered, and never on
// pages where it would get in the way (checkout, account, staff tools).
// Remembering that it was shown is a strictly necessary preference, kept
// in this browser only.
// ============================================================

export const PROMPT_KEY = 'wc-signup-prompt';
/** Seconds on the site before the prompt appears. */
export const PROMPT_DELAY_SECONDS = 20;
/** After "No thanks" or closing it, the prompt stays away this long. */
export const PROMPT_QUIET_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Pages where the prompt never shows (prefix match). */
export const PROMPT_HIDDEN_ON = [
  '/checkout',
  '/cart',
  '/account',
  '/admin',
  '/serialgen',
  '/seed',
  '/cookies',
  '/privacy',
  '/unsubscribe',
  '/check-product',
  '/welcomeuser',
  '/login',
  '/signup',
];

export interface PromptMemory {
  /** When the prompt was last shown or closed (ISO). */
  seenAt?: string;
  /** Set once the visitor joins from anywhere on the site. */
  joined?: boolean;
}

export function parsePromptMemory(raw: string | null): PromptMemory {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object') return {};
    const m = v as Record<string, unknown>;
    return {
      ...(typeof m.seenAt === 'string' ? { seenAt: m.seenAt } : {}),
      ...(m.joined === true ? { joined: true } : {}),
    };
  } catch {
    return {};
  }
}

export function isHiddenPath(pathname: string): boolean {
  return PROMPT_HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Whether the prompt may show now. */
export function shouldShowPrompt(opts: {
  pathname: string;
  consentAnswered: boolean;
  memory: PromptMemory;
  now?: Date;
}): boolean {
  const { pathname, consentAnswered, memory, now = new Date() } = opts;
  if (!consentAnswered || memory.joined || isHiddenPath(pathname)) return false;
  if (memory.seenAt) {
    const seen = new Date(memory.seenAt).getTime();
    if (Number.isFinite(seen) && now.getTime() - seen < PROMPT_QUIET_DAYS * DAY_MS) return false;
  }
  return true;
}

export function readPromptMemory(): PromptMemory {
  if (typeof window === 'undefined') return {};
  try {
    return parsePromptMemory(window.localStorage.getItem(PROMPT_KEY));
  } catch {
    return {};
  }
}

export function writePromptMemory(update: PromptMemory): void {
  if (typeof window === 'undefined') return;
  try {
    const next = { ...readPromptMemory(), ...update };
    window.localStorage.setItem(PROMPT_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the prompt may show again on the next visit.
  }
}
