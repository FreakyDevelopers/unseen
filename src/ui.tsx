import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { color, radius, space, type } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 22, tint = color.ink }: { name: IconName; size?: number; tint?: string }) {
  return <Ionicons name={name} size={size} color={tint} />;
}

export function T({
  v = 'body',
  tint = color.ink,
  style,
  children,
  ...rest
}: {
  v?: keyof typeof type;
  tint?: string;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
}) {
  return (
    <Text style={[type[v], { color: tint }, style]} {...rest}>
      {children}
    </Text>
  );
}

export const tap = () => void Haptics.selectionAsync().catch(() => undefined);

type BtnKind = 'ink' | 'marker' | 'ghost' | 'nightGhost';

export function Btn({
  label,
  icon,
  kind = 'ink',
  onPress,
  disabled,
  busy,
  style,
}: {
  label: string;
  icon?: IconName;
  kind?: BtnKind;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { ink: color.ink, marker: color.marker, ghost: 'transparent', nightGhost: color.nightCard }[kind];
  const fg = { ink: color.paper, marker: color.ink, ghost: color.ink, nightGhost: color.nightText }[kind];
  const border = kind === 'ghost' ? color.ink : kind === 'nightGhost' ? color.nightLine : bg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        {
          minHeight: 56,
          borderRadius: radius.m,
          backgroundColor: bg,
          borderWidth: 1.5,
          borderColor: border,
          paddingHorizontal: space.xl,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.s,
          opacity: disabled ? 0.45 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        },
        style,
      ]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={20} tint={fg} /> : null}
      <T v="label" tint={fg} style={{ fontSize: 16 }}>
        {label}
      </T>
    </Pressable>
  );
}

/** A segmented choice, used on the dark editor and the light settings screen. */
export function Segmented<V extends string | number>({
  options,
  value,
  onChange,
  night,
}: {
  options: { value: V; label: string; locked?: boolean }[];
  value: V;
  onChange: (v: V) => void;
  night?: boolean;
}) {
  const track = night ? color.nightCard : color.paper;
  const line = night ? color.nightLine : color.line;
  const on = night ? color.nightText : color.ink;
  return (
    <View
      accessibilityRole="radiogroup"
      style={{ flexDirection: 'row', backgroundColor: track, borderRadius: radius.m, borderWidth: 1, borderColor: line, padding: 3 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={{
              flex: 1,
              minHeight: 40,
              borderRadius: radius.m - 3,
              backgroundColor: active ? on : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 5,
            }}>
            {o.locked ? <Icon name="lock-closed" size={12} tint={active ? track : night ? color.nightSub : color.sub} /> : null}
            <T v="smallStrong" tint={active ? track : night ? color.nightSub : color.sub}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Text with an ink redaction bar that sweeps across it once, after the screen appears.
 * Respects the "remove animations" accessibility setting.
 */
export function Redacted({ children, delay = 500, style }: { children: string; delay?: number; style?: StyleProp<TextStyle> }) {
  const [progress] = useState(() => new Animated.Value(0));
  const [w, setW] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        progress.setValue(1);
        return;
      }
      Animated.timing(progress, {
        toValue: 1,
        duration: 700,
        delay,
        easing: Easing.bezier(0.7, 0, 0.2, 1),
        useNativeDriver: false,
      }).start();
    });
    return () => {
      cancelled = true;
    };
  }, [delay, progress]);
  return (
    <View style={{ alignSelf: 'flex-start' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityLabel={`${children}, hidden`}>
      <Text style={[type.display, { color: color.ink }, style]}>{children}</Text>
      <Animated.View
        style={{
          position: 'absolute',
          left: -6,
          top: 2,
          bottom: -6,
          width: progress.interpolate({ inputRange: [0, 1], outputRange: [0, w + 8] }),
          backgroundColor: color.ink,
          borderRadius: 3,
        }}
      />
    </View>
  );
}

/** Shows a message for a moment. The parent clears it after about 2.5 seconds. */
export function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return <ToastBody key={message} message={message} />;
}

function ToastBody({ message }: { message: string }) {
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(y, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [y]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute',
        left: space.l,
        right: space.l,
        bottom: 120,
        backgroundColor: color.marker,
        borderRadius: radius.m,
        paddingVertical: space.m,
        paddingHorizontal: space.l,
        opacity: y,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
      }}>
      <T v="label">{message}</T>
    </Animated.View>
  );
}

/** A solid strip behind the clock and battery, so scrolled content never runs under them. */
export function StatusScrim({ height, tint = color.fog }: { height: number; tint?: string }) {
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, backgroundColor: tint }} />;
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.m }, style]}>{children}</View>;
}
