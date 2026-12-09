import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { engineAvailable } from 'unseen-engine';

import { startSession } from '@/session';
import { useSettings } from '@/settings';
import { color, radius, space, type } from '@/theme';
import { Btn, Icon, Redacted, Row, StatusScrim, T, tap, type IconName } from '@/ui';

const REMOVED: { icon: IconName; title: string; body: string }[] = [
  { icon: 'location-outline', title: 'Where it was taken', body: 'GPS coordinates precise enough to find a front door.' },
  { icon: 'phone-portrait-outline', title: 'Which phone took it', body: 'Make, model, lens and serial numbers.' },
  { icon: 'time-outline', title: 'When', body: 'Date, time and time zone, to the second.' },
  { icon: 'happy-outline', title: 'Faces, plates, numbers and QR codes', body: 'Found on the phone and covered. You choose which, and can cover anything else by hand.' },
];

export default function Home() {
  const insets = useSafeAreaInsets();
  const { pro } = useSettings();
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    setBusy(true);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: pro,
        selectionLimit: pro ? 30 : 1,
        quality: 1,
      });
      if (res.canceled || res.assets.length === 0) return;
      startSession(res.assets.map((a) => ({ uri: a.uri, name: a.fileName, mime: a.mimeType })));
      router.push('/edit');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.fog }}>
    <ScrollView
      style={{ flex: 1, backgroundColor: color.fog }}
      contentContainerStyle={{ paddingTop: insets.top + space.m, paddingBottom: insets.bottom + space.xxl, paddingHorizontal: space.xl }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: space.xxl }}>
        <Row style={{ gap: space.s }}>
          <View style={{ width: 22, height: 8, borderRadius: 2, backgroundColor: color.ink }} />
          <T v="label">Unseen</T>
        </Row>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          hitSlop={12}
          onPress={() => {
            tap();
            router.push('/settings');
          }}>
          <Icon name="settings-outline" />
        </Pressable>
      </Row>

      <T v="display">Share the photo.</T>
      <T v="display">Not where</T>
      <Redacted>you live.</Redacted>

      <T tint={color.sub} style={{ marginTop: space.xl, maxWidth: 520 }}>
        Every photo quietly carries the place it was taken, the phone that took it and the minute you pressed the button.
        Unseen strips all of it and covers faces, number plates and phone numbers before you send.
      </T>

      <Btn
        label={pro ? 'Choose photos' : 'Choose a photo'}
        icon="images-outline"
        busy={busy}
        disabled={!engineAvailable}
        onPress={() => void pick()}
        style={{ marginTop: space.xl }}
      />
      {!engineAvailable ? (
        <T v="small" tint={color.bad} style={{ marginTop: space.s }}>
          This preview cannot clean photos. Install the Android app.
        </T>
      ) : null}

      <ShareHint />

      <T v="h2" style={{ marginTop: space.xxl, marginBottom: space.m }}>
        What never leaves your phone
      </T>
      {REMOVED.map((r) => (
        <Row key={r.title} style={{ alignItems: 'flex-start', paddingVertical: space.m, borderTopWidth: 1, borderTopColor: color.line }}>
          <Icon name={r.icon} size={22} tint={color.ink} />
          <View style={{ flex: 1 }}>
            <T v="label">{r.title}</T>
            <T v="small" tint={color.sub}>
              {r.body}
            </T>
          </View>
        </Row>
      ))}

      <View style={{ marginTop: space.xl, padding: space.l, borderRadius: radius.m, backgroundColor: color.ink }}>
        <T v="label" tint={color.paper}>
          No uploads. No account. No ads.
        </T>
        <T v="small" tint={color.nightSub} style={{ marginTop: 4 }}>
          Detection runs on the phone itself. The code is public, so anyone can check.
        </T>
      </View>
    </ScrollView>
    <StatusScrim height={insets.top} />
    </View>
  );
}

/** A tiny drawing of the Android share sheet, with Unseen in it. */
function ShareHint() {
  const tiles: { label: string; us?: boolean }[] = [{ label: 'Messages' }, { label: 'Unseen', us: true }, { label: 'Mail' }, { label: 'Drive' }];
  return (
    <View style={{ marginTop: space.xl, padding: space.l, borderRadius: radius.l, backgroundColor: color.paper, borderWidth: 1, borderColor: color.line }}>
      <T v="label">Faster from any app</T>
      <T v="small" tint={color.sub} style={{ marginTop: 2 }}>
        In Gallery, WhatsApp or Files, tap Share and pick Unseen.
      </T>
      <Row style={{ marginTop: space.l, justifyContent: 'space-between' }}>
        {tiles.map((t) => (
          <View key={t.label} style={{ alignItems: 'center', gap: 6, flex: 1 }}>
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                backgroundColor: t.us ? color.ink : color.fog,
                borderWidth: t.us ? 0 : 1,
                borderColor: color.line,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              {t.us ? <View style={{ width: 26, height: 8, borderRadius: 2, backgroundColor: color.marker }} /> : null}
            </View>
            <T v="small" tint={t.us ? color.ink : color.sub} style={t.us ? type.smallStrong : undefined}>
              {t.label}
            </T>
          </View>
        ))}
      </Row>
    </View>
  );
}
