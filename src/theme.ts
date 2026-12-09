// Design tokens. Light "fog" screens around a dark editor where the photo is the hero.
// Ink-black redaction bars and one marker-yellow highlight carry the identity.

export const color = {
  fog: '#ECEEF1',
  paper: '#F8F9FB',
  ink: '#1B1F2A',
  sub: '#596071',
  line: '#D3D8E0',
  marker: '#FFC531',
  good: '#178A5E',
  bad: '#B8372A',

  // editor (dark)
  night: '#111419',
  nightCard: '#1C2029',
  nightLine: '#2C3240',
  nightSub: '#98A0B3',
  nightText: '#EEF0F4',
} as const;

export const font = {
  display: 'BricolageGrotesque_800ExtraBold',
  heading: 'BricolageGrotesque_700Bold',
  body: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  strong: 'InstrumentSans_600SemiBold',
} as const;

// A 1.25 modular scale from a 16 px body.
export const type = {
  display: { fontFamily: font.display, fontSize: 40, lineHeight: 42, letterSpacing: -1.2 },
  h1: { fontFamily: font.heading, fontSize: 28, lineHeight: 32, letterSpacing: -0.6 },
  h2: { fontFamily: font.heading, fontSize: 20, lineHeight: 25, letterSpacing: -0.2 },
  body: { fontFamily: font.body, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: font.strong, fontSize: 15, lineHeight: 20 },
  small: { fontFamily: font.body, fontSize: 13.5, lineHeight: 19 },
  smallStrong: { fontFamily: font.strong, fontSize: 13.5, lineHeight: 19 },
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 36 } as const;

export const radius = { s: 8, m: 14, l: 22, pill: 999 } as const;
