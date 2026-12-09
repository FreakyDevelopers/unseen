import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Linking, Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { REPO_URL } from '@/links';
import { canBuy, usePurchase } from '@/pro';
import { rescanAutoMarks } from '@/session';
import { FREE_COLOR, SOLID_COLORS, updateSettings, useSettings, type OutputSize, type TextMode } from '@/settings';
import { color, radius, space } from '@/theme';
import { Icon, Row, StatusScrim, Segmented, T, tap } from '@/ui';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const s = useSettings();
  const { restore } = usePurchase();

  return (
    <View style={{ flex: 1, backgroundColor: color.fog }}>
    <ScrollView
      style={{ flex: 1, backgroundColor: color.fog }}
      contentContainerStyle={{ paddingTop: insets.top + space.s, paddingBottom: insets.bottom + space.xxl, paddingHorizontal: space.xl }}>
      <Row style={{ height: 52, marginBottom: space.m }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => router.back()}>
          <Icon name="arrow-back" />
        </Pressable>
        <T v="h1">Settings</T>
      </Row>

      {!s.pro ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tap();
            router.push('/pro');
          }}
          style={{ padding: space.l, borderRadius: radius.l, backgroundColor: color.ink, marginBottom: space.xl, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <View style={{ width: 30, height: 10, borderRadius: 2, backgroundColor: color.marker }} />
          <View style={{ flex: 1 }}>
            <T v="label" tint={color.paper}>
              Unlock Pro, pay once
            </T>
            <T v="small" tint={color.nightSub}>
              Many photos at once, emoji covers, more colours
            </T>
          </View>
          <Icon name="chevron-forward" size={18} tint={color.nightSub} />
        </Pressable>
      ) : null}

      <Section title="When a photo opens">
        <Toggle
          label="Cover faces straight away"
          hint="You can still uncover any face by tapping it."
          value={s.autoFaces}
          onChange={(v) => {
            updateSettings({ autoFaces: v });
            rescanAutoMarks();
          }}
        />
        <Field label="Cover text straight away" hint="Personal means number plates, phone numbers, emails, links, addresses and QR codes.">
          <Segmented<TextMode>
            value={s.autoText}
            onChange={(v) => {
              updateSettings({ autoText: v });
              rescanAutoMarks();
            }}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'personal', label: 'Personal' },
              { value: 'all', label: 'All text' },
            ]}
          />
        </Field>
      </Section>

      <Section title="The clean copy">
        <Field label="Size" hint="Small files send faster. Original keeps every pixel.">
          <Segmented<OutputSize>
            value={s.output}
            onChange={(v) => updateSettings({ output: v })}
            options={[
              { value: 'original', label: 'Original' },
              { value: 'large', label: 'Large' },
              { value: 'small', label: 'Small' },
            ]}
          />
        </Field>
        <Field label="Solid cover colour" hint={s.pro ? 'Used when the style is Solid.' : 'Ink is free. The other colours come with Pro.'}>
          <Row style={{ gap: space.m, flexWrap: 'wrap' }}>
            {SOLID_COLORS.map((c) => {
              const locked = !c.free && !s.pro;
              const active = (s.pro ? s.solidColor : FREE_COLOR) === c.value;
              return (
                <Pressable
                  key={c.value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={locked ? `${c.name}, part of Pro` : c.name}
                  onPress={() => {
                    tap();
                    if (locked) router.push('/pro');
                    else updateSettings({ solidColor: c.value });
                  }}
                  style={{ alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      backgroundColor: c.value,
                      borderWidth: active ? 3 : 1,
                      borderColor: active ? color.ink : color.line,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}>
                    {locked ? <Icon name="lock-closed" size={14} tint={color.ink} /> : null}
                  </View>
                  <T v="small" tint={color.sub}>
                    {c.name}
                  </T>
                </Pressable>
              );
            })}
          </Row>
        </Field>
      </Section>

      <Section title="Your privacy">
        <T tint={color.sub}>
          Unseen has no servers and no account. Photos are read and changed on this phone only. Detection uses models built
          into the app, so it works in flight mode. Copies Unseen makes are deleted when you close a photo and again when the
          app opens. The only time it goes online is to talk to Google Play about the Pro purchase.
        </T>
      </Section>

      <Section title="Help">
        <Link
          label="Show the how-to in the editor again"
          onPress={() => {
            tap();
            updateSettings({ tipsSeen: false });
          }}
        />
        <T v="small" tint={color.sub}>
          In the editor, yellow boxes get covered and dashed ones stay visible. Tap a box to switch it. Tap Cover more on the
          photo to draw your own.
        </T>
      </Section>

      <Section title="About">
        {canBuy ? <Link label="I already bought Pro" onPress={restore} /> : null}
        {REPO_URL ? <Link label="Read the code on GitHub" onPress={() => void Linking.openURL(REPO_URL)} /> : null}
        <T v="small" tint={color.sub} style={{ marginTop: space.s }}>
          Unseen {Constants.expoConfig?.version ?? ''}. Free and open source under GPL-3.0.
        </T>
        {!canBuy ? (
          <Toggle label="Pro (test builds only)" hint="Buying works only in the copy from Google Play." value={s.pro} onChange={(v) => updateSettings({ pro: v })} />
        ) : null}
      </Section>
    </ScrollView>
    <StatusScrim height={insets.top} />
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: space.xl }}>
      <T v="h2" style={{ marginBottom: space.m }}>
        {title}
      </T>
      <View style={{ gap: space.l }}>{children}</View>
    </View>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.s }}>
      <View>
        <T v="label">{label}</T>
        {hint ? (
          <T v="small" tint={color.sub}>
            {hint}
          </T>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row>
      <View style={{ flex: 1 }}>
        <T v="label">{label}</T>
        {hint ? (
          <T v="small" tint={color.sub}>
            {hint}
          </T>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={(v) => {
          tap();
          onChange(v);
        }}
        trackColor={{ true: color.ink, false: color.line }}
        thumbColor={value ? color.marker : color.paper}
      />
    </Row>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8} style={{ paddingVertical: 4 }}>
      <T v="label" style={{ textDecorationLine: 'underline' }}>
        {label}
      </T>
    </Pressable>
  );
}
