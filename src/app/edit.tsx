import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  View,
  type LayoutRectangle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canSaveToGallery, clearWorkFiles, render, saveToGallery, shareMany, type Effect, type Region } from 'unseen-engine';

import {
  addMark,
  clearSession,
  groupOf,
  removeMark,
  setCurrent,
  setGroup,
  toggleMark,
  undoDrawn,
  useSession,
  type Group,
  type Mark,
  type Photo,
} from '@/session';
import {
  EMOJIS,
  FREE_COLOR,
  getSettings,
  markAskedForSupport,
  OUTPUT_PX,
  shouldAskForSupport,
  SOLID_COLORS,
  updateSettings,
  useSettings,
} from '@/settings';
import { color, radius, space } from '@/theme';
import { Btn, Icon, Row, Segmented, T, tap, Toast, type IconName } from '@/ui';

const regionsOf = (marks: Mark[]): Region[] => marks.filter((m) => m.on).map(({ x, y, w, h, shape }) => ({ x, y, w, h, shape }));

type Shape = 'rect' | 'oval';

export default function Edit() {
  const insets = useSafeAreaInsets();
  const { photos, current } = useSession();
  const settings = useSettings();
  const { pro, strength, emoji } = settings;
  // Pro-only choices fall back to the free ones if Pro is off.
  const effect: Effect = !pro && settings.effect === 'emoji' ? 'blur' : settings.effect;
  const solidColor = pro ? settings.solidColor : FREE_COLOR;
  const { extra } = useLocalSearchParams<{ extra?: string }>();
  const photo = photos[current];

  const [drawing, setDrawing] = useState(false);
  const [shape, setShape] = useState<Shape>('rect');
  const [tips, setTips] = useState(!settings.tipsSeen);
  const [compare, setCompare] = useState(false);
  const [report, setReport] = useState(false);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [askSupport, setAskSupport] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  const [preview, setPreview] = useState<{ id: string; key: string; uri: string } | null>(null);

  const marks = useMemo(() => photo?.marks ?? [], [photo]);
  const regions = useMemo(() => regionsOf(marks), [marks]);
  const renderKey = photo ? JSON.stringify([photo.id, regions, effect, strength, solidColor, emoji]) : '';

  // Live preview: re-render a small copy whenever the marks or the effect change.
  useEffect(() => {
    if (!photo || photo.status !== 'ready' || regions.length === 0) return;
    let alive = true;
    const t = setTimeout(() => {
      render(photo.uri, regions, { mode: effect, strength, color: solidColor, emoji, maxSize: 1440, quality: 85, preview: true })
        .then((r) => alive && setPreview({ id: photo.id, key: renderKey, uri: r.uri }))
        .catch(() => undefined);
    }, 80);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // renderKey captures every input that changes the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderKey, photo?.status]);

  if (!photo) {
    return (
      <View style={{ flex: 1, backgroundColor: color.night, alignItems: 'center', justifyContent: 'center', gap: space.l }}>
        <T tint={color.nightText}>No photo open.</T>
        <Btn label="Back" kind="nightGhost" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const showPreview = !compare && regions.length > 0 && preview?.id === photo.id ? preview.uri : null;
  const allReady = photos.every((p) => p.status !== 'scanning');
  const inGroup = (g: Group) => marks.filter((m) => groupOf(m) === g);
  const faces = inGroup('face');
  const personal = inGroup('personal');
  const other = inGroup('other');
  const drawn = marks.filter((m) => m.source === 'manual');

  const close = () => {
    clearSession();
    clearWorkFiles();
    try {
      Sharing.clearSharedPayloads();
    } catch {
      // Older builds without share-in support have nothing to clear.
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const finalize = async () => {
    const ready = photos.filter((p) => p.status === 'ready');
    const out = [];
    for (const p of ready) {
      out.push(
        await render(p.uri, regionsOf(p.marks), {
          mode: effect,
          strength,
          color: solidColor,
          emoji,
          maxSize: OUTPUT_PX[settings.output],
          quality: 92,
          format: p.png ? 'png' : 'jpeg',
        }),
      );
    }
    return out;
  };

  /** A clean copy went out. Now and then, after that, the support note may show. */
  const helped = () => {
    updateSettings({ shares: getSettings().shares + 1 });
    if (shouldAskForSupport()) {
      markAskedForSupport();
      setTimeout(() => setAskSupport(true), 900);
    }
  };

  const share = async () => {
    setBusy('share');
    try {
      const out = await finalize();
      if (out.length === 1) {
        await Sharing.shareAsync(out[0].uri, {
          mimeType: out[0].uri.endsWith('.png') ? 'image/png' : 'image/jpeg',
          dialogTitle: 'Share the clean copy',
        });
      } else if (out.length > 1) {
        await shareMany(out.map((o) => o.uri));
      }
      helped();
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Could not share');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      const out = await finalize();
      for (const o of out) await saveToGallery(o.uri);
      setToast(out.length > 1 ? `${out.length} clean copies saved to Pictures/Unseen` : 'Clean copy saved to Pictures/Unseen');
      helped();
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(null);
    }
  };

  const chooseEffect = (e: Effect) => {
    if (e === 'emoji' && !pro) {
      router.push('/pro');
      return;
    }
    updateSettings({ effect: e });
  };

  const closeTips = () => {
    setTips(false);
    updateSettings({ tipsSeen: true });
  };

  const startDrawing = () => {
    tap();
    setTips(false);
    setDrawing(true);
  };

  const hiddenExtra = Number(extra ?? 0);

  return (
    <View style={{ flex: 1, backgroundColor: color.night, paddingTop: insets.top }}>
      <StatusBar style="light" />

      <Row style={{ paddingHorizontal: space.l, height: 52, justifyContent: 'space-between' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={close}>
          <Icon name="close" size={26} tint={color.nightText} />
        </Pressable>
        <T v="label" tint={color.nightText}>
          {drawing ? 'Cover more' : photos.length > 1 ? `Photo ${current + 1} of ${photos.length}` : 'Clean this photo'}
        </T>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="How it works"
          hitSlop={12}
          onPress={() => {
            tap();
            setTips((t) => !t);
          }}>
          <Icon name="help-circle-outline" size={26} tint={color.nightText} />
        </Pressable>
      </Row>

      {hiddenExtra > 0 && !drawing ? (
        <Pressable onPress={() => router.push('/pro')} style={{ marginHorizontal: space.l, marginBottom: space.s, padding: space.m, borderRadius: radius.m, backgroundColor: color.nightCard }}>
          <T v="small" tint={color.nightText}>
            You shared {hiddenExtra + 1} photos. The free version cleans one at a time.{' '}
            <T v="smallStrong" tint={color.marker}>
              Pro cleans them all together.
            </T>
          </T>
        </Pressable>
      ) : null}

      <Stage
        photo={photo}
        marks={marks}
        previewUri={showPreview}
        drawing={drawing}
        shape={shape}
        onCompare={setCompare}
        onToggle={(id) => {
          tap();
          toggleMark(photo.id, id);
        }}
        onRemove={(id) => {
          tap();
          removeMark(photo.id, id);
          setToast('Box removed');
        }}
        onDraw={(box) => addMark(photo.id, box, shape)}
        onStartDrawing={startDrawing}
      />

      {tips && !drawing ? <Tips onClose={closeTips} /> : null}

      {photos.length > 1 && !drawing ? <Strip photos={photos} current={current} /> : null}

      {drawing ? (
        <View style={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + space.m, gap: space.m }}>
          <T v="small" tint={color.nightSub}>
            Drag a finger over anything else you want hidden: a name tag, a house number, a screen. Tap one of your boxes to
            switch it off, or hold it to delete it.
          </T>
          <Segmented<Shape>
            night
            value={shape}
            onChange={setShape}
            options={[
              { value: 'rect', label: 'Box' },
              { value: 'oval', label: 'Circle' },
            ]}
          />
          <Row style={{ gap: space.s }}>
            <Btn
              label="Undo"
              icon="arrow-undo-outline"
              kind="nightGhost"
              disabled={drawn.length === 0}
              onPress={() => undoDrawn(photo.id)}
            />
            <Btn label="Done" icon="checkmark" kind="marker" onPress={() => setDrawing(false)} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : (
        <View style={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + space.m, gap: space.m }}>
          <ReportBar photo={photo} faces={faces.length} onOpen={() => setReport(true)} />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.s }}>
            {(
              [
                { g: 'face', icon: 'happy-outline', label: 'Faces', list: faces },
                { g: 'personal', icon: 'card-outline', label: 'Personal info', list: personal },
                { g: 'other', icon: 'text-outline', label: 'Other text', list: other },
              ] as const
            ).map(({ g, icon, label, list }) => (
              <GroupChip
                key={g}
                icon={icon}
                label={label}
                count={list.length}
                on={list.length > 0 && list.every((m) => m.on)}
                disabled={photo.status !== 'ready' || list.length === 0}
                onPress={() => setGroup(photo.id, g, !list.every((m) => m.on))}
              />
            ))}
          </ScrollView>

          <Segmented
            night
            value={effect}
            onChange={chooseEffect}
            options={[
              { value: 'blur', label: 'Blur' },
              { value: 'pixelate', label: 'Pixelate' },
              { value: 'solid', label: 'Solid' },
              { value: 'emoji', label: 'Emoji', locked: !pro },
            ]}
          />

          <StyleOptions effect={effect} pro={pro} strength={strength} solidColor={solidColor} emoji={emoji} />

          <Row style={{ gap: space.s }}>
            <Btn
              label={photos.length > 1 ? `Share all ${photos.length}` : 'Share clean copy'}
              icon="share-outline"
              kind="marker"
              busy={busy === 'share'}
              disabled={!allReady || busy !== null}
              onPress={() => void share()}
              style={{ flex: 1 }}
            />
            {canSaveToGallery() ? (
              <Btn
                label="Save"
                kind="nightGhost"
                busy={busy === 'save'}
                disabled={!allReady || busy !== null}
                onPress={() => void save()}
              />
            ) : null}
          </Row>
        </View>
      )}

      <ReportSheet photo={photo} faces={faces.length} visible={report} onClose={() => setReport(false)} />
      <SupportSheet visible={askSupport} onClose={() => setAskSupport(false)} />
      <Toast message={toast} />
    </View>
  );
}

// ---------------- first-time how-to ----------------

function Tips({ onClose }: { onClose: () => void }) {
  const rows: { mark: 'on' | 'off' | 'draw'; text: string }[] = [
    { mark: 'on', text: 'Yellow boxes get covered. Tap one to leave that spot visible.' },
    { mark: 'off', text: 'Dashed boxes stay visible. Tap one to cover it.' },
    { mark: 'draw', text: 'Missed something? Tap Cover more on the photo and drag over it.' },
  ];
  return (
    <View style={{ marginHorizontal: space.l, marginBottom: space.m, padding: space.l, borderRadius: radius.m, backgroundColor: color.nightCard, borderWidth: 1, borderColor: color.nightLine, gap: space.m }}>
      {rows.map((r) => (
        <Row key={r.mark} style={{ alignItems: 'flex-start' }}>
          {r.mark === 'draw' ? (
            <View style={{ width: 26, height: 20, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="brush-outline" size={18} tint={color.marker} />
            </View>
          ) : (
            <View
              style={{
                width: 26,
                height: 18,
                marginTop: 1,
                borderRadius: 4,
                borderWidth: r.mark === 'on' ? 2 : 1.5,
                borderStyle: r.mark === 'on' ? 'solid' : 'dashed',
                borderColor: r.mark === 'on' ? color.marker : 'rgba(255,255,255,0.75)',
              }}
            />
          )}
          <T v="small" tint={color.nightText} style={{ flex: 1 }}>
            {r.text}
          </T>
        </Row>
      ))}
      <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={{ alignSelf: 'flex-end' }}>
        <T v="smallStrong" tint={color.marker}>
          Got it
        </T>
      </Pressable>
    </View>
  );
}

// ---------------- photo stage ----------------

function Stage({
  photo,
  marks,
  previewUri,
  drawing,
  shape,
  onCompare,
  onToggle,
  onRemove,
  onDraw,
  onStartDrawing,
}: {
  photo: Photo;
  marks: Mark[];
  previewUri: string | null;
  drawing: boolean;
  shape: Shape;
  onCompare: (on: boolean) => void;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onDraw: (box: { x: number; y: number; w: number; h: number }) => void;
  onStartDrawing: () => void;
}) {
  const [box, setBox] = useState<LayoutRectangle | null>(null);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const a = photo.analysis;

  // Where the photo actually sits inside the stage (it is letterboxed to fit).
  const fit = useMemo(() => {
    if (!box || !a) return null;
    const s = Math.min(box.width / a.width, box.height / a.height);
    const w = a.width * s;
    const h = a.height * s;
    return { x: (box.width - w) / 2, y: (box.height - h) / 2, w, h };
  }, [box, a]);

  const fitRef = useRef(fit);
  const start = useRef({ x: 0, y: 0 });
  const onDrawRef = useRef(onDraw);
  useEffect(() => {
    fitRef.current = fit;
    onDrawRef.current = onDraw;
  });

  // The refs are read only inside touch handlers, never while rendering.
  /* eslint-disable react-hooks/refs */
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          start.current = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
          setDraft({ ...start.current, w: 0, h: 0 });
        },
        onPanResponderMove: (_e, g) => {
          const { x, y } = start.current;
          setDraft({ x: Math.min(x, x + g.dx), y: Math.min(y, y + g.dy), w: Math.abs(g.dx), h: Math.abs(g.dy) });
        },
        onPanResponderRelease: (_e, g) => {
          const f = fitRef.current;
          setDraft(null);
          if (!f) return;
          const { x, y } = start.current;
          const l = Math.max(f.x, Math.min(x, x + g.dx));
          const t = Math.max(f.y, Math.min(y, y + g.dy));
          const r = Math.min(f.x + f.w, Math.max(x, x + g.dx));
          const b = Math.min(f.y + f.h, Math.max(y, y + g.dy));
          if (r - l < 12 || b - t < 12) return;
          tap();
          onDrawRef.current({ x: (l - f.x) / f.w, y: (t - f.y) / f.h, w: (r - l) / f.w, h: (b - t) / f.h });
        },
        onPanResponderTerminate: () => setDraft(null),
      }),
    [],
  );
  /* eslint-enable react-hooks/refs */

  const labelOf = (m: Mark) => {
    if (m.source === 'face') return 'Face';
    if (m.source === 'manual') return 'Your box';
    const kinds: Record<string, string> = { plate: 'Number plate', number: 'Number', contact: 'Email, link or handle', address: 'Address', code: 'QR code or barcode' };
    return `${kinds[m.kind ?? ''] ?? 'Text'} ${m.text ?? ''}`;
  };

  return (
    <View style={{ flex: 1, marginHorizontal: space.s, marginBottom: space.m }} onLayout={(e) => setBox(e.nativeEvent.layout)}>
      <Image
        source={{ uri: previewUri ?? photo.uri }}
        style={{ position: 'absolute', inset: 0 }}
        contentFit="contain"
        transition={0}
        accessibilityLabel="The photo you are cleaning"
      />

      {fit ? (
        <View style={{ position: 'absolute', left: fit.x, top: fit.y, width: fit.w, height: fit.h }} pointerEvents="box-none">
          {marks.map((m) => {
            // While drawing, only your own boxes answer taps, so a new box can start on top of a face.
            const live = !drawing || m.source === 'manual';
            return (
              <Pressable
                key={m.id}
                pointerEvents={live ? 'auto' : 'none'}
                accessibilityRole="switch"
                accessibilityState={{ checked: m.on }}
                accessibilityLabel={labelOf(m)}
                accessibilityHint={m.source === 'manual' ? 'Tap to switch, hold to delete' : 'Tap to cover or uncover'}
                hitSlop={8}
                onPress={() => onToggle(m.id)}
                onLongPress={m.source === 'manual' ? () => onRemove(m.id) : undefined}
                style={{
                  position: 'absolute',
                  left: m.x * fit.w,
                  top: m.y * fit.h,
                  width: m.w * fit.w,
                  height: m.h * fit.h,
                  borderRadius: m.shape === 'oval' ? 999 : 4,
                  borderWidth: m.on ? 2 : 1.5,
                  borderStyle: m.on ? 'solid' : 'dashed',
                  borderColor: m.on ? color.marker : 'rgba(255,255,255,0.75)',
                  backgroundColor: m.on ? 'transparent' : 'rgba(17,20,25,0.18)',
                  zIndex: m.source === 'manual' ? 2 : 1,
                }}
              />
            );
          })}
        </View>
      ) : null}

      {drawing ? (
        <View style={{ position: 'absolute', inset: 0, zIndex: 1 }} {...pan.panHandlers}>
          {draft ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: draft.x,
                top: draft.y,
                width: draft.w,
                height: draft.h,
                borderWidth: 2,
                borderColor: color.marker,
                backgroundColor: 'rgba(255,197,49,0.18)',
                borderRadius: shape === 'oval' ? 999 : 4,
              }}
            />
          ) : null}
        </View>
      ) : null}

      {photo.status === 'scanning' ? <Scanning /> : null}

      {photo.status === 'error' ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.m, backgroundColor: color.bad }}>
          <T v="small" tint="#fff">
            {photo.error ?? 'This photo could not be read.'}
          </T>
        </View>
      ) : null}

      {photo.status === 'ready' && !drawing ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cover more. Draw a box over anything else you want hidden"
            onPress={onStartDrawing}
            style={({ pressed }) => ({
              position: 'absolute',
              left: space.s,
              bottom: space.s,
              paddingHorizontal: space.m,
              height: 40,
              borderRadius: radius.pill,
              backgroundColor: color.nightText,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              zIndex: 3,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            })}>
            <Icon name="brush" size={17} tint={color.ink} />
            <T v="smallStrong">Cover more</T>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hold to see the original"
            onPressIn={() => onCompare(true)}
            onPressOut={() => onCompare(false)}
            style={{ position: 'absolute', right: space.s, bottom: space.s, paddingHorizontal: space.m, height: 40, borderRadius: radius.pill, backgroundColor: 'rgba(17,20,25,0.78)', flexDirection: 'row', alignItems: 'center', gap: 6, zIndex: 3 }}>
            <Icon name="eye-outline" size={16} tint={color.nightText} />
            <T v="smallStrong" tint={color.nightText}>
              Hold to compare
            </T>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

// ---------------- the row under the style picker ----------------

function StyleOptions({ effect, pro, strength, solidColor, emoji }: { effect: Effect; pro: boolean; strength: number; solidColor: string; emoji: string }) {
  if (effect === 'solid') {
    return (
      <Row style={{ gap: space.s, minHeight: 40 }}>
        <T v="small" tint={color.nightSub} style={{ width: 64 }}>
          Colour
        </T>
        {SOLID_COLORS.map((c) => {
          const locked = !c.free && !pro;
          const active = solidColor === c.value;
          return (
            <Pressable
              key={c.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={locked ? `${c.name}, part of Pro` : c.name}
              hitSlop={4}
              onPress={() => {
                tap();
                if (locked) router.push('/pro');
                else updateSettings({ solidColor: c.value });
              }}
              style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.value, borderWidth: active ? 3 : 1, borderColor: active ? color.marker : color.nightLine, alignItems: 'center', justifyContent: 'center' }}>
              {locked ? <Icon name="lock-closed" size={11} tint={color.ink} /> : null}
            </Pressable>
          );
        })}
      </Row>
    );
  }
  if (effect === 'emoji') {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.xs, alignItems: 'center', minHeight: 40 }}>
        {EMOJIS.map((e) => (
          <Pressable
            key={e}
            accessibilityRole="radio"
            accessibilityState={{ selected: emoji === e }}
            onPress={() => {
              tap();
              updateSettings({ emoji: e });
            }}
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: emoji === e ? color.marker : 'transparent' }}>
            <Text style={{ fontSize: 22 }}>{e}</Text>
          </Pressable>
        ))}
      </ScrollView>
    );
  }
  return (
    <Row style={{ minHeight: 40, justifyContent: 'space-between' }}>
      <T v="small" tint={color.nightSub}>
        Strength
      </T>
      <StrengthDots value={strength} onChange={(v) => updateSettings({ strength: v })} />
    </Row>
  );
}

/** A marker line sweeping down the photo while it is checked. */
function Scanning() {
  const [y] = useState(() => new Animated.Value(0));
  const [h, setH] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(y, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [y]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      <Animated.View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          height: 3,
          backgroundColor: color.marker,
          shadowColor: color.marker,
          shadowOpacity: 0.9,
          shadowRadius: 12,
          elevation: 6,
          transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, h - 3)] }) }],
        }}
      />
      <View style={{ position: 'absolute', bottom: space.s, alignSelf: 'center', paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(17,20,25,0.8)' }}>
        <T v="smallStrong" tint={color.nightText}>
          Looking for faces, text and hidden data
        </T>
      </View>
    </View>
  );
}

function Strip({ photos, current }: { photos: Photo[]; current: number }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: space.m }} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}>
      {photos.map((p, i) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          accessibilityLabel={`Photo ${i + 1}`}
          accessibilityState={{ selected: i === current }}
          onPress={() => {
            tap();
            setCurrent(i);
          }}
          style={{ width: 52, height: 52, borderRadius: radius.s, overflow: 'hidden', borderWidth: 2, borderColor: i === current ? color.marker : 'transparent' }}>
          <Image source={{ uri: p.uri }} style={{ flex: 1 }} contentFit="cover" />
          {p.status === 'scanning' ? (
            <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(17,20,25,0.55)', alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={color.marker} size="small" />
            </View>
          ) : null}
        </Pressable>
      ))}
    </ScrollView>
  );
}

// ---------------- controls ----------------

function GroupChip({
  icon,
  label,
  count,
  on,
  locked,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  count: number;
  on: boolean;
  locked?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled: !!disabled }}
      accessibilityLabel={`${label}, ${count} found${locked ? ', part of Pro' : ''}`}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={{
        height: 40,
        paddingHorizontal: space.m,
        borderRadius: radius.pill,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: on ? color.marker : color.nightCard,
        borderWidth: 1,
        borderColor: on ? color.marker : color.nightLine,
        opacity: disabled ? 0.5 : 1,
      }}>
      <Icon name={locked ? 'lock-closed' : icon} size={16} tint={on ? color.ink : color.nightText} />
      <T v="smallStrong" tint={on ? color.ink : color.nightText}>
        {label}
      </T>
      <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.ink : color.nightLine }}>
        <T v="smallStrong" tint={on ? color.marker : color.nightText} style={{ fontSize: 12, lineHeight: 16 }}>
          {count}
        </T>
      </View>
    </Pressable>
  );
}

function StrengthDots({ value, onChange, disabled }: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: disabled ? 0.35 : 1 }} accessibilityLabel={`Strength ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`Strength ${n}`}
          hitSlop={6}
          onPress={() => {
            tap();
            onChange(n);
          }}
          style={{ width: 22, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 8 + n * 2, height: 8 + n * 2, borderRadius: 99, backgroundColor: n <= value ? color.marker : color.nightLine }} />
        </Pressable>
      ))}
    </View>
  );
}

// ---------------- what the photo gives away ----------------

type Leak = { icon: IconName; title: string; detail: string };

function leaksOf(photo: Photo, faces: number): Leak[] {
  const m = photo.analysis?.meta;
  const out: Leak[] = [];
  if (m?.latitude != null && m.longitude != null) {
    out.push({
      icon: 'location',
      title: 'Exact location',
      detail: `${m.latitude.toFixed(5)}, ${m.longitude.toFixed(5)}${m.altitude != null ? `, ${Math.round(m.altitude)} m up` : ''}`,
    });
  }
  if (m?.takenAt) out.push({ icon: 'time', title: 'When it was taken', detail: prettyDate(m.takenAt) });
  const phone = [m?.make, m?.model].filter(Boolean).join(' ');
  if (phone) out.push({ icon: 'phone-portrait', title: 'Your phone', detail: m?.lens ? `${phone}, ${m.lens}` : phone });
  if (m?.owner) out.push({ icon: 'person', title: 'A name', detail: m.owner });
  if (m?.software) out.push({ icon: 'code-slash', title: 'Editing app', detail: m.software });
  const known = out.length;
  if (m && m.tagCount > known) out.push({ icon: 'albums', title: 'Other hidden details', detail: `${m.tagCount - known} more camera and file tags` });
  if (faces > 0) out.push({ icon: 'happy', title: faces === 1 ? 'A face' : `${faces} faces`, detail: 'Found in the picture itself' });
  const personal = photo.marks.filter((x) => x.source === 'text' && x.kind && x.kind !== 'text');
  if (personal.length > 0) {
    out.push({ icon: 'car', title: 'Personal info in the picture', detail: `${personal.length} found: plates, numbers, emails, addresses or codes` });
  }
  return out;
}

function prettyDate(exif: string) {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/.exec(exif);
  if (!m) return exif;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function ReportBar({ photo, faces, onOpen }: { photo: Photo; faces: number; onOpen: () => void }) {
  if (photo.status !== 'ready') {
    return (
      <View style={{ height: 56, borderRadius: radius.m, backgroundColor: color.nightCard, justifyContent: 'center', paddingHorizontal: space.l }}>
        <T v="small" tint={color.nightSub}>
          {photo.status === 'error' ? 'Nothing to report.' : 'Checking what this photo gives away…'}
        </T>
      </View>
    );
  }
  const leaks = leaksOf(photo, faces);
  const summary = leaks.length === 0 ? 'No hidden details found' : leaks.length === 1 ? 'This photo gives away 1 thing' : `This photo gives away ${leaks.length} things`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Shows the full list"
      onPress={() => {
        tap();
        onOpen();
      }}
      style={{ minHeight: 56, borderRadius: radius.m, backgroundColor: color.nightCard, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.l, gap: space.m }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: leaks.length ? color.marker : color.good }} />
      <View style={{ flex: 1 }}>
        <T v="label" tint={color.nightText}>
          {summary}
        </T>
        <T v="small" tint={color.nightSub} numberOfLines={1}>
          {leaks.length ? leaks.map((l) => l.title).join(', ') : 'Unseen still writes a brand-new file'}
        </T>
      </View>
      <Icon name="chevron-up" size={18} tint={color.nightSub} />
    </Pressable>
  );
}

function ReportSheet({ photo, faces, visible, onClose }: { photo: Photo; faces: number; visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const leaks = leaksOf(photo, faces);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: color.paper, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, padding: space.xl, paddingBottom: insets.bottom + space.xl }}>
        <T v="h1">{leaks.length ? 'What this photo carries' : 'Nothing hidden found'}</T>
        <T tint={color.sub} style={{ marginTop: space.s, marginBottom: space.l }}>
          {leaks.length
            ? 'Anyone who gets the original file can read all of this. The copy you share has none of the hidden details, and covers what you choose.'
            : 'This file had no location or phone details. Unseen still writes a fresh copy with nothing attached.'}
        </T>
        {leaks.map((l) => (
          <Row key={l.title} style={{ paddingVertical: space.m, borderTopWidth: 1, borderTopColor: color.line, alignItems: 'flex-start' }}>
            <Icon name={l.icon} size={20} />
            <View style={{ flex: 1 }}>
              <T v="label">{l.title}</T>
              <T v="small" tint={color.sub}>
                {l.detail}
              </T>
            </View>
            <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: color.ink }}>
              <T v="smallStrong" tint={color.marker} style={{ fontSize: 12, lineHeight: 16 }}>
                {l.icon === 'happy' || l.icon === 'car' ? 'You choose' : 'Removed'}
              </T>
            </View>
          </Row>
        ))}
        <Btn label="Got it" onPress={onClose} style={{ marginTop: space.l }} />
      </View>
    </Modal>
  );
}


// ---------------- the occasional support note ----------------

function SupportSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: color.paper, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, padding: space.xl, paddingBottom: insets.bottom + space.xl }}>
        <View style={{ width: 48, height: 14, borderRadius: 3, backgroundColor: color.marker, marginBottom: space.l }} />
        <T v="h1">A small ask from us</T>
        <T tint={color.sub} style={{ marginTop: space.s }}>
          You already have everything you need to share photos safely, and that stays free. Unseen is made by independent
          developers, with no ads and no tracking. If it has helped you, taking up Pro is a one-time way to help us build
          the next useful tool.
        </T>
        <T v="small" tint={color.sub} style={{ marginTop: space.m }}>
          Pro also adds a few extras: many photos at once, emoji covers and more cover colours.
        </T>
        <Btn
          label="Support us with Pro"
          icon="heart-outline"
          onPress={() => {
            onClose();
            router.push('/pro');
          }}
          style={{ marginTop: space.xl }}
        />
        <Btn label="Not now" kind="ghost" onPress={onClose} style={{ marginTop: space.s }} />
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            tap();
            updateSettings({ neverAsk: true });
            onClose();
          }}
          style={{ alignSelf: 'center', marginTop: space.m, padding: space.xs }}>
          <T v="small" tint={color.sub} style={{ textDecorationLine: 'underline' }}>
            {"Don't show this again"}
          </T>
        </Pressable>
      </View>
    </Modal>
  );
}
