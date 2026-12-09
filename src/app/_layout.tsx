import {
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
} from '@expo-google-fonts/instrument-sans';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { clearWorkFiles } from 'unseen-engine';

import { ProProvider } from '@/pro';
import { color } from '@/theme';

void SplashScreen.preventAutoHideAsync();

// Leftover copies from an earlier run are deleted the moment the app opens.
clearWorkFiles();

export default function Layout() {
  const [loaded, error] = useFonts({
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
  });

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <ProProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: color.fog },
          animation: 'fade_from_bottom',
        }}>
        <Stack.Screen name="edit" options={{ contentStyle: { backgroundColor: color.night }, animation: 'fade' }} />
        <Stack.Screen name="expo-sharing" options={{ animation: 'none', contentStyle: { backgroundColor: color.night } }} />
        <Stack.Screen name="pro" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack>
    </ProProvider>
  );
}
