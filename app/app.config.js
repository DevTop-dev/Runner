// Az app ezt a weboldalt nyitja meg. Más cím: GitHubon a RUNNER_URL változó.
module.exports = {
  expo: {
    name: 'Runner',
    slug: 'runner',
    scheme: 'runner',
    version: '1.0.0',
    orientation: 'portrait',
    userInterfaceStyle: 'dark',
    backgroundColor: '#000000',
    icon: './assets/icon.png',
    android: {
      package: 'ro.runnerapp.cluj',
      versionCode: Number(process.env.RUNNER_VERSION_CODE || 1),
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', monochromeImage: './assets/monochrome.png', backgroundColor: '#000000' },
      permissions: ['android.permission.VIBRATE'],
      blockedPermissions: [
        'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.SYSTEM_ALERT_WINDOW',
      ],
    },
    extra: { serverUrl: process.env.RUNNER_URL || 'https://runner.nemetimilan139.workers.dev' },
    plugins: [
      ['expo-location', {
        isAndroidForegroundServiceEnabled: true,
        isAndroidBackgroundLocationEnabled: false,
        locationWhenInUsePermission: 'A Runner a futásod méréséhez használja a helyzetedet.',
      }],
      ['expo-notifications', { icon: './assets/notification.png', color: '#FF6B00' }],
      ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 240, backgroundColor: '#000000' }],
      'expo-sqlite',
    ],
  },
};
