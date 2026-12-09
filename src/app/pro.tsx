import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canBuy, usePurchase } from '@/pro';
import { rescanAutoMarks } from '@/session';
import { useSettings } from '@/settings';
import { color, radius, space } from '@/theme';
import { Btn, Icon, Row, T, type IconName } from '@/ui';

const PERKS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'albums-outline', title: 'Many photos at once', body: 'Pick or share up to 30 photos and clean them all in one go.' },
  { icon: 'happy-outline', title: 'Emoji covers', body: 'Hide faces behind a smiley, a cat or a flower instead of a blur.' },
  { icon: 'color-palette-outline', title: 'Every cover colour', body: 'White, marker yellow, grey, rose and sky as well as ink.' },
  { icon: 'heart-outline', title: 'Keeps Unseen independent', body: 'One payment. No subscription, no ads, ever.' },
];

export default function Pro() {
  const insets = useSafeAreaInsets();
  const { pro } = useSettings();
  const { price, busy, error, buy, restore } = usePurchase();

  if (pro) {
    return (
      <View style={{ flex: 1, backgroundColor: color.fog, padding: space.xl, justifyContent: 'center', gap: space.m }}>
        <View style={{ width: 64, height: 18, borderRadius: 4, backgroundColor: color.marker }} />
        <T v="display">Pro is yours.</T>
        <T tint={color.sub}>Batches, emoji covers and every colour are on. Thank you for keeping this app independent.</T>
        <Btn
          label="Done"
          onPress={() => {
            rescanAutoMarks();
            router.back();
          }}
          style={{ marginTop: space.l }}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.fog }}>
      <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: insets.top + space.l }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={() => router.back()} style={{ alignSelf: 'flex-end' }}>
          <Icon name="close" size={26} />
        </Pressable>
        <T v="display" style={{ marginTop: space.l }}>
          A little extra.
        </T>
        <T v="display">Pay once.</T>
        <T tint={color.sub} style={{ marginTop: space.m, marginBottom: space.xl }}>
          Everything that keeps you safe is free: hidden data removal, faces, plates, numbers, QR codes, drawing your own boxes and every basic style. Pro adds a few extras.
        </T>
        {PERKS.map((p) => (
          <Row key={p.title} style={{ alignItems: 'flex-start', paddingVertical: space.m, borderTopWidth: 1, borderTopColor: color.line }}>
            <Icon name={p.icon} size={22} />
            <View style={{ flex: 1 }}>
              <T v="label">{p.title}</T>
              <T v="small" tint={color.sub}>
                {p.body}
              </T>
            </View>
          </Row>
        ))}
      </ScrollView>
      <View style={{ padding: space.xl, paddingBottom: insets.bottom + space.l, gap: space.s, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.paper }}>
        {canBuy ? (
          <>
            <Btn label={busy ? 'Opening Google Play…' : price ? `Unlock Pro for ${price}` : 'Unlock Pro'} kind="ink" busy={busy} onPress={buy} />
            <Pressable accessibilityRole="button" onPress={restore} style={{ alignSelf: 'center', padding: space.s }}>
              <T v="small" tint={color.sub} style={{ textDecorationLine: 'underline' }}>
                I already bought it
              </T>
            </Pressable>
            {error ? (
              <T v="small" tint={color.bad} style={{ textAlign: 'center' }}>
                {error}
              </T>
            ) : null}
          </>
        ) : (
          <View style={{ padding: space.m, borderRadius: radius.m, backgroundColor: color.fog }}>
            <T v="small" tint={color.sub}>
              Buying works in the copy installed from Google Play. In this test build, switch Pro on at the bottom of Settings.
            </T>
          </View>
        )}
      </View>
    </View>
  );
}
