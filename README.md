# Unseen

**Share the photo, not where you live.**

Every photo your phone takes carries hidden details: the GPS position it was taken at, the phone model, and the
exact minute. Faces, number plates and phone numbers in the picture give away the rest. Unseen cleans all of it,
on the phone, before you send.

- **Strips hidden data.** Location, date, phone model, lens, serial numbers, owner name, editing app. The copy you
  share is a brand-new file with nothing attached.
- **Covers faces automatically.** Found on the device with Google's bundled ML Kit model. Tap a face to uncover it.
- **Finds personal text**: number plates (including two-row bike plates), phone and ID numbers, emails, UPI ids,
  links, @handles, addresses and QR codes or barcodes. Reads English and Hindi (Devanagari) text. Large photos are
  also checked in overlapping pieces, so small faces and far-away plates are caught.
- **Draw your own boxes or circles** over anything else, with undo.
- **Blur, pixelate or solid ink cover**, five strengths.
- **Pro (one-time)**: many photos at once, emoji covers and more cover colours.
- **Works from the share menu.** In Gallery, WhatsApp or Files, tap Share and pick Unseen.
- **Shows what the photo was about to give away**, so you can see the difference.

No account. No servers. No ads. No analytics. Detection models are built into the app, so it works in flight mode.
The only network use is Google Play's billing service for the one-time Pro purchase.

## How it works

| Part | Where |
|---|---|
| Screens | React Native with Expo Router, in [`src/app`](src/app) |
| Face and text detection, blurring, writing the clean file | A small native Android module in Kotlin, [`modules/unseen-engine`](modules/unseen-engine) |
| Receiving photos from other apps | `expo-sharing` share-in support |

The clean copy is drawn from the decoded pixels into a new bitmap and encoded fresh, so no metadata from the
original can survive. Blur is applied by shrinking the region to a few pixels and growing it back, which destroys
the detail rather than hiding it under a filter.

Copies Unseen makes live in the app's private cache and are deleted when you close a photo and every time the app
starts.

## Build it yourself

You need Node 20+, JDK 21 and the Android SDK.

```bash
npm install
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease
```

The APK lands in `android/app/build/outputs/apk/release/`. Builds from source include every Pro feature
switch in Settings for testing; the Play Store version is how the project is funded.

## Contributing

Issues and pull requests are welcome, especially:

- Better plate detection for more countries
- Translations
- iPhone support (the engine is Android-only today)

## Licence

GPL-3.0. You can use, study, change and share this code. If you publish a changed version, you must publish its
source under the same licence. The name "Unseen" and the app icon are not covered by the licence: please use your
own for forks you publish.
