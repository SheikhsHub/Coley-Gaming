/**
 * Capacitor configuration for wrapping All Here as a native iOS / Android app.
 * Web builds on Vercel ignore this file; run `npx cap add ios && npx cap sync`
 * on macOS with Xcode to produce a TestFlight / App Store build.
 */
const config = {
  appId: 'com.sheikhshub.allhere',
  appName: 'All Here',
  webDir: 'dist',
  backgroundColor: '#F5F1E8',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
  },
  ios: {
    contentInset: 'always',
    preferredContentMode: 'mobile',
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#F5F1E8',
    },
  },
};

export default config;
