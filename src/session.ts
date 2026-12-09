// The photos being cleaned right now. Lives only in memory: nothing about them is ever saved.
import { useSyncExternalStore } from 'react';
import { analyze, type Analysis, type TextKind } from 'unseen-engine';

import { getSettings } from './settings';

export type Mark = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shape: 'rect' | 'oval';
  source: 'face' | 'text' | 'manual';
  kind?: TextKind;
  text?: string;
  on: boolean;
};

export type Photo = {
  id: string;
  uri: string;
  name: string;
  png: boolean;
  status: 'scanning' | 'ready' | 'error';
  error?: string;
  analysis?: Analysis;
  marks: Mark[];
};

export type Incoming = { uri: string; name?: string | null; mime?: string | null };

let photos: Photo[] = [];
let current = 0;
let version = 0;
const listeners = new Set<() => void>();
let snapshot = { photos, current, version };

function emit() {
  version++;
  snapshot = { photos, current, version };
  listeners.forEach((l) => l());
}

let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function useSession() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
}

export function getPhotos() {
  return photos;
}

export function setCurrent(i: number) {
  current = Math.max(0, Math.min(i, photos.length - 1));
  emit();
}

export function clearSession() {
  photos = [];
  current = 0;
  emit();
}

export function startSession(items: Incoming[]) {
  photos = items.map((it, i) => {
    const name = it.name || `photo-${i + 1}`;
    const png = (it.mime ?? '').includes('png') || name.toLowerCase().endsWith('.png');
    return { id: uid('p'), uri: it.uri, name, png, status: 'scanning' as const, marks: [] };
  });
  current = 0;
  emit();
  // Scan one after another so a big batch does not exhaust memory.
  void (async () => {
    for (const p of photos.slice()) await scan(p.id);
  })();
}

export function rescanAutoMarks() {
  photos = photos.map((p) => (p.analysis ? { ...p, marks: [...autoMarks(p.analysis), ...p.marks.filter((m) => m.source === 'manual')] } : p));
  emit();
}

async function scan(id: string) {
  const p = photos.find((x) => x.id === id);
  if (!p) return;
  try {
    const analysis = await analyze(p.uri);
    patch(id, (x) => ({ ...x, status: 'ready', analysis, marks: [...autoMarks(analysis), ...x.marks] }));
  } catch (e) {
    console.warn('analyze failed', e);
    patch(id, (x) => ({
      ...x,
      status: 'error',
      error: 'Unseen could not open this photo. Try sharing it again, or choose it from inside the app.',
    }));
  }
}

/** The three groups the editor offers: faces, personal text (plates, numbers, emails, addresses, codes), other text. */
export type Group = 'face' | 'personal' | 'other';

export function groupOf(m: Mark): Group | null {
  if (m.source === 'face') return 'face';
  if (m.source === 'text') return m.kind && m.kind !== 'text' ? 'personal' : 'other';
  return null;
}

function autoMarks(a: Analysis): Mark[] {
  const s = getSettings();
  const faces: Mark[] = a.faces.map((f) => ({
    id: uid('f'),
    x: f.x, y: f.y, w: f.w, h: f.h,
    shape: 'oval',
    source: 'face',
    on: s.autoFaces,
  }));
  const texts: Mark[] = a.texts.map((t) => {
    const kind = t.kind === 'face' ? 'text' : t.kind;
    const on = s.autoText === 'all' || (s.autoText === 'personal' && kind !== 'text');
    return {
      id: uid('t'),
      x: t.x, y: t.y, w: t.w, h: t.h,
      shape: 'rect',
      source: 'text',
      kind,
      text: 'text' in t ? t.text : undefined,
      on,
    };
  });
  return [...faces, ...texts];
}

function patch(id: string, fn: (p: Photo) => Photo) {
  photos = photos.map((p) => (p.id === id ? fn(p) : p));
  emit();
}

export function toggleMark(photoId: string, markId: string) {
  patch(photoId, (p) => ({ ...p, marks: p.marks.map((m) => (m.id === markId ? { ...m, on: !m.on } : m)) }));
}

export function removeMark(photoId: string, markId: string) {
  patch(photoId, (p) => ({ ...p, marks: p.marks.filter((m) => m.id !== markId) }));
}

/** Take away the box the user drew last. */
export function undoDrawn(photoId: string) {
  patch(photoId, (p) => {
    const i = p.marks.map((m) => m.source).lastIndexOf('manual');
    return i < 0 ? p : { ...p, marks: p.marks.filter((_, j) => j !== i) };
  });
}

export function setGroup(photoId: string, group: Group, on: boolean) {
  patch(photoId, (p) => ({ ...p, marks: p.marks.map((m) => (groupOf(m) === group ? { ...m, on } : m)) }));
}

export function addMark(photoId: string, box: { x: number; y: number; w: number; h: number }, shape: 'rect' | 'oval') {
  patch(photoId, (p) => ({ ...p, marks: [...p.marks, { id: uid('m'), ...box, shape, source: 'manual', on: true }] }));
}
