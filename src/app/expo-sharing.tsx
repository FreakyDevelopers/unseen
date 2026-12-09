// Opened by Android when someone shares photos to Unseen from another app.
import { router } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { startSession } from '@/session';
import { getSettings } from '@/settings';
import { color } from '@/theme';

export default function ShareIn() {
  const { resolvedSharedPayloads, isResolving, error } = useIncomingShare();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || isResolving) return;
    const images = resolvedSharedPayloads.filter(
      (p): p is typeof p & { contentUri: string } => p.contentType === 'image' && !!p.contentUri,
    );
    if (images.length === 0 && !error) return;
    done.current = true;
    if (images.length === 0) {
      router.replace('/');
      return;
    }
    const list = getSettings().pro ? images : images.slice(0, 1);
    startSession(
      list.map((p) => ({ uri: p.contentUri, name: p.originalName, mime: p.contentMimeType })),
    );
    router.replace({ pathname: '/edit', params: { extra: String(images.length - list.length) } });
  }, [resolvedSharedPayloads, isResolving, error]);

  return (
    <View style={{ flex: 1, backgroundColor: color.night, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={color.marker} size="large" />
    </View>
  );
}
