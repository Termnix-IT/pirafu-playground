// How the browser that checks the lobby is started, by the machine it runs on: it draws with Direct3D 11 on Windows,
// with Metal on a Mac, and with the processor (SwiftShader) elsewhere.
const BY_PLATFORM = {
  win32: ['--use-angle=d3d11', '--enable-gpu'],
  darwin: ['--use-angle=metal', '--enable-gpu'],
}
export const LAUNCH = {
  // (--autoplay-policy: a browser that is driven lets every page sound at once; this one asks for the visitor's doing
  // first, as the browsers of visitors do)
  args: [...(BY_PLATFORM[process.platform] ?? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=document-user-activation-required'],
  // On the Macs of CI a browser without a window calls a page back some 30 times a second, even an empty one, and with
  // a window 60 times: the pace of the lobby cannot be checked without one.
  headless: process.platform !== 'darwin',
}
