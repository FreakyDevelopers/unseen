// Small persisted settings, kept in one JSON file on the phone.
import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import type { Effect } from 'unseen-engine';

export type TextMode = 'off' | 'personal' | 'all';
export type OutputSize = 'original' | 'large' | 'small';

export type Settings = {
  effect: Effect;
  strength: number;
  solidColor: string;
  autoFaces: boolean;
  autoText: TextMode;
  output: OutputSize;
  emoji: string;
  pro: boolean;
  shares: number;
  /** The editor's short how-to has been dismissed. */
  tipsSeen: boolean;
  /** The support note: how often it was shown, when, and whether the user asked never to see it. */
  askCount: number;
  askedAt: number;
  askedAtShares: number;
  neverAsk: boolean;
};

const defaults: Settings = {
  effect: 'blur',
  strength: 3,
  solidColor: '#1B1F2A',
  autoFaces: true,
  autoText: 'personal',
  output: 'original',
  emoji: '🙂',
  pro: false,
  shares: 0,
  tipsSeen: false,
  askCount: 0,
  askedAt: 0,
  askedAtShares: 0,
  neverAsk: false,
};

const file = new File(Paths.document, 'settings.json');

function load(): Settings {
  try {
    if (file.exists) return { ...defaults, ...(JSON.parse(file.textSync()) as Partial<Settings>) };
  } catch {
    // A broken file just means starting from the defaults.
  }
  return defaults;
}

let state: Settings = load();
const listeners = new Set<() => void>();

export function getSettings() {
  return state;
}

export function updateSettings(patch: Partial<Settings>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  try {
    if (!file.exists) file.create();
    file.write(JSON.stringify(state));
  } catch {
    // Settings still apply for this session even if saving failed.
  }
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const OUTPUT_PX: Record<OutputSize, number> = { original: 0, large: 2560, small: 1600 };

/** Ink is free; the rest come with Pro. */
export const SOLID_COLORS = [
  { name: 'Ink', value: '#1B1F2A', free: true },
  { name: 'White', value: '#F4F5F7', free: false },
  { name: 'Marker', value: '#FFC531', free: false },
  { name: 'Grey', value: '#7A808C', free: false },
  { name: 'Rose', value: '#E25C7A', free: false },
  { name: 'Sky', value: '#4C8DF6', free: false },
] as const;

export const FREE_COLOR = SOLID_COLORS[0].value;

export const EMOJIS = ['🙂', '😎', '🐱', '🐶', '🌸', '⭐', '🙈', '👻'] as const;

const DAY = 24 * 60 * 60 * 1000;

/**
 * Whether to show the support note now. Only after the app has helped (3 clean copies),
 * then at most once per 10 more copies and 7 days. Never with Pro, never after "Don't show this again".
 */
export function shouldAskForSupport(now = Date.now()): boolean {
  const s = state;
  if (s.pro || s.neverAsk) return false;
  if (s.askCount === 0) return s.shares >= 3;
  return s.shares - s.askedAtShares >= 10 && now - s.askedAt >= 7 * DAY;
}

export function markAskedForSupport(now = Date.now()) {
  updateSettings({ askCount: state.askCount + 1, askedAt: now, askedAtShares: state.shares });
}
