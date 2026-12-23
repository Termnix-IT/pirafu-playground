// How the browser that checks the lobby draws, by the machine it runs on: Direct3D 11 on Windows, Metal on a Mac,
// and the processor (SwiftShader) elsewhere.
const BY_PLATFORM = {
  win32: ['--use-angle=d3d11', '--enable-gpu'],
  darwin: ['--use-angle=metal', '--enable-gpu'],
}
export const LAUNCH = [...(BY_PLATFORM[process.platform] ?? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=document-user-activation-required']
