// After the SDK 57 migration to `@react-native-vector-icons/*`, icon .ttf files
// are autolinked in dev/prod builds and shipped in Expo Go — no CDN prewarm
// needed. This hook stays for backwards compat with _layout.tsx but is now
// a no-op that resolves immediately.

export const useIconFonts = (): readonly [boolean, Error | null] => [true, null];
