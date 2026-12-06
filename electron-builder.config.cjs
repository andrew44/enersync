/**
 * Packaging for macOS (one universal build for Intel and Apple Silicon) and Windows.
 *
 * Signing is optional:
 *   - macOS: with a Developer ID certificate (CSC_LINK / CSC_NAME) the app is signed with the
 *     hardened runtime, and notarized when APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and
 *     APPLE_TEAM_ID are set. Without one it is ad-hoc signed, which Apple Silicon requires
 *     before it will run an app at all.
 *   - Windows: set WIN_CSC_LINK (or CSC_LINK) to a code signing certificate to sign.
 */
const hasMacCert = !!(process.env.CSC_LINK || process.env.CSC_NAME)
const canNotarize = !!(process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID)

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.enersync.app',
  productName: 'EnerSync',
  copyright: 'Copyright © 2026 EnerSync',
  artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
  directories: { output: 'release', buildResources: 'build' },
  files: ['out/**/*', 'package.json'],
  asar: true,
  // The license agreement and the open-source notices, readable from Settings → About.
  // electron-builder itself keeps Electron's LICENSE (as LICENSE.electron.txt) and Chromium's
  // LICENSES.chromium.html: in Contents/Resources on macOS, next to the executable on Windows.
  extraResources: [
    { from: 'LICENSE.txt', to: 'LICENSE.txt' },
    { from: 'THIRD_PARTY_NOTICES.txt', to: 'THIRD_PARTY_NOTICES.txt' }
  ],

  mac: {
    category: 'public.app-category.music',
    icon: 'build/icon.png',
    target: [
      { target: 'dmg', arch: ['universal'] },
      { target: 'zip', arch: ['universal'] }
    ],
    darkModeSupport: true,
    minimumSystemVersion: '12.0',
    // Shown by macOS the first time EnerSync opens music in these places.
    extendInfo: {
      NSDesktopFolderUsageDescription: 'EnerSync reads energy levels and writes star ratings in the music files you add.',
      NSDocumentsFolderUsageDescription: 'EnerSync reads energy levels and writes star ratings in the music files you add.',
      NSDownloadsFolderUsageDescription: 'EnerSync reads energy levels and writes star ratings in the music files you add.',
      NSRemovableVolumesUsageDescription: 'EnerSync reads energy levels and writes star ratings in the music files you add from this drive.',
      NSNetworkVolumesUsageDescription: 'EnerSync reads energy levels and writes star ratings in the music files you add from this network drive.'
    },
    ...(hasMacCert
      ? { hardenedRuntime: true, notarize: canNotarize }
      : { identity: '-', hardenedRuntime: false, notarize: false })
  },
  dmg: {
    title: '${productName} ${version}',
    background: 'build/dmg-background.png',
    iconSize: 112,
    window: { width: 660, height: 420 },
    contents: [
      { x: 180, y: 222, type: 'file' },
      { x: 480, y: 222, type: 'link', path: '/Applications' }
    ]
  },

  win: {
    icon: 'build/icon.png',
    target: [
      { target: 'nsis', arch: ['x64'] },
      { target: 'portable', arch: ['x64'] }
    ]
  },
  // A standard installer that shows the license agreement before installing.
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    license: 'LICENSE.txt',
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'EnerSync',
    uninstallDisplayName: 'EnerSync',
    artifactName: '${productName}-${version}-win-x64-setup.${ext}'
  },
  portable: {
    artifactName: '${productName}-${version}-win-x64-portable.${ext}'
  },

  linux: {
    icon: 'build/icon.png',
    category: 'Audio',
    target: [{ target: 'AppImage', arch: ['x64'] }]
  },

  publish: null
}
