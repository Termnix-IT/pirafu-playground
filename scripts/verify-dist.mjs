import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog } from './catalog.mjs';
import { SITE, sitemapOf } from './sitemap.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function walk(directory, relative = '') {
  const result = [];
  for (const entry of await fs.readdir(path.join(directory, relative), { withFileTypes: true })) {
    const name = relative ? `${relative}/${entry.name}` : entry.name;
    assert(!entry.isSymbolicLink(), `配信物にシンボリックリンクを含められません: ${name}`);
    if (entry.isDirectory()) result.push(...await walk(directory, name));
    else {
      assert(entry.isFile(), `配信物は通常ファイルである必要があります: ${name}`);
      result.push(name);
    }
  }
  return result.sort();
}

function stringsIn(value, result = new Set()) {
  if (typeof value === 'string') result.add(value);
  else if (Array.isArray(value)) value.forEach((item) => stringsIn(item, result));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => stringsIn(item, result));
  return result;
}

// How long an MP3 is (MPEG-1 Layer III), counted from its frames of 1152 samples. The first frame carries no sound,
// only notes on how the file was made. The count runs a little over the sound a player gives: the short silences an
// encoder puts at the head and the tail are in it.
function mp3Seconds(bytes) {
  const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const RATES = [44100, 48000, 32000];
  let at = bytes.toString('latin1', 0, 3) === 'ID3' ? 10 + (((bytes[6] & 127) << 21) | ((bytes[7] & 127) << 14) | ((bytes[8] & 127) << 7) | (bytes[9] & 127)) : 0;
  let frames = 0;
  let rate = 0;
  while (at + 4 <= bytes.length) {
    const head = bytes.readUInt32BE(at);
    const kbps = KBPS[(head >>> 12) & 15];
    if (head >>> 17 !== 0x7ffd || !kbps || !RATES[(head >>> 10) & 3]) break;
    rate = RATES[(head >>> 10) & 3];
    frames += 1;
    at += Math.floor(144000 * kbps / rate) + ((head >>> 9) & 1);
  }
  assert(frames > 1 && at === bytes.length, 'MP3のフレームを最後まで数えられませんでした');
  return (frames - 1) * 1152 / rate;
}

async function verifyDist() {
  const dist = path.join(root, 'dist');
  assert(!(await fs.lstat(dist)).isSymbolicLink(), 'dist自体をシンボリックリンクにできません');
  const files = await walk(dist);
  assert(files.includes('index.html'), 'dist/index.htmlが必要です');
  assert(files.includes('_headers'), 'dist/_headersが必要です');
  assert(!files.includes('404.html'), 'SPA配信のためトップレベルの404.htmlを生成しないでください');

  const expected = await validateCatalog(root);
  const compiled = JSON.parse(await fs.readFile(path.join(root, 'src/data/generated/catalog.json'), 'utf8'));
  assert.deepEqual(compiled, expected.catalog, '生成カタログが検証済み公開データと一致しません');
  const expectedMedia = new Map([...expected.media].map(([name, bytes]) => [`generated/${name}`, bytes]));
  const actualMedia = files.filter((name) => name.startsWith('generated/'));
  assert.deepEqual(actualMedia, [...expectedMedia.keys()].sort(), '配信画像の過不足、非掲載画像または古い画像があります');

  const deliveredStrings = stringsIn(compiled);
  const activeLaunchUrls = new Set(compiled.projects
    .filter((project) => project.launchEnabled && project.launch.type === 'external')
    .map((project) => project.launch.url));
  const forbiddenUrls = new Set();
  const hiddenText = new Set();
  for (const name of await fs.readdir(path.join(root, 'catalog/projects'))) {
    const record = JSON.parse(await fs.readFile(path.join(root, 'catalog/projects', name), 'utf8'));
    if (record.publication.visibility === 'hidden') {
      // Test whole content strings; generic IDs such as "hidden" can legitimately occur in application logic.
      for (const value of [record.project.title, record.project.description]) {
        if (!deliveredStrings.has(value)) hiddenText.add(value);
      }
    }
    if (record.launch.url && (record.publication.visibility === 'hidden' || !record.publication.launchEnabled)) {
      if (!activeLaunchUrls.has(record.launch.url)) forbiddenUrls.add(record.launch.url);
    }
  }

  // Fixed site icons, the share image, robots.txt and the theme bootstrap script are copied from public/ unchanged; nothing else may sit beside them.
  const siteAssets = ['favicon.svg', 'apple-touch-icon.png', 'og-image.png', 'robots.txt', 'theme.js'];
  for (const name of siteAssets) {
    assert(files.includes(name), `サイト用の固定ファイルがありません: ${name}`);
    assert((await fs.readFile(path.join(dist, name))).equals(await fs.readFile(path.join(root, 'public', name))), `サイト用の固定ファイルが元ファイルと一致しません: ${name}`);
  }

  // The sitemap names every listed work and nothing else, and robots.txt points at it.
  assert(files.includes('sitemap.xml') && (await fs.readFile(path.join(dist, 'sitemap.xml'), 'utf8')) === sitemapOf(expected.catalog), 'sitemap.xmlが掲載中の作品と一致しません');
  assert((await fs.readFile(path.join(root, 'public/robots.txt'), 'utf8')).split(/\r?\n/u).includes(`Sitemap: ${SITE}/sitemap.xml`), 'robots.txtがsitemap.xmlを指していません');

  // The 3D lobby (scripts/build-lobby.mjs) sits under lobby/. Its 3D space must be the copy kept in the
  // repository, byte for byte, and hold nothing but what the lobby loads. Its key visuals and banners must be
  // exactly the ones its data names, and its works must be works that the portal lists.
  const spaceDirectory = path.join(root, 'prototypes/playground-lobby/space');
  const spaceFiles = await walk(spaceDirectory);
  const spaceTextures = JSON.parse(await fs.readFile(path.join(spaceDirectory, 'space-textures.json'), 'utf8'));
  assert(Array.isArray(spaceTextures) && spaceTextures.every((name) => /^[a-z0-9_]+\.webp$/.test(name)), 'space-textures.jsonはテクスチャのファイル名の配列である必要があります');
  const spaceRequired = ['space.glb', 'space-textures.json', 'ao_room.webp', 'ao_terms.webp', 'ao_floor.webp', ...spaceTextures];
  for (const name of spaceRequired) assert(spaceFiles.includes(name), `公開用の3D空間にファイルがありません: space/${name}`);
  for (const name of spaceFiles) {
    assert(spaceRequired.includes(name) || /^stills\/[a-z]+-[a-z]+(?:-[st])?\.webp$/.test(name), `公開用の3D空間に置けないファイルです: space/${name}`);
  }
  const lobbySpace = new Map();
  for (const name of spaceFiles) lobbySpace.set(`lobby/assets/${name}`, await fs.readFile(path.join(spaceDirectory, name)));
  // The resident of the lobby's room: the web copy of her model (the lobby's character/ folder, made by
  // prototypes/playground-character/tools/build-web.mjs), byte for byte. It is the model and the pictures the model
  // names, and no other file: the source model is never published. The file must be whole (a GLB of the length
  // its header gives, in two parts), and everything it draws on must be in it or beside it: a picture left inside
  // the model would be read through a blob: address, and a buffer kept elsewhere would be fetched from there, both
  // of which the site's policy stops. The model carries its terms of use (the VRM's metadata), and goes out with them.
  const characterDirectory = path.join(root, 'prototypes/playground-lobby/character');
  const characterModel = await fs.readFile(path.join(characterDirectory, 'hiyori.vrm'));
  assert(characterModel.length > 28 && characterModel.readUInt32LE(0) === 0x46546c67 && characterModel.readUInt32LE(4) === 2 && characterModel.readUInt32LE(16) === 0x4e4f534a, 'ロビーの住人のモデルがGLB形式ではありません: character/hiyori.vrm');
  const characterBinAt = 20 + characterModel.readUInt32LE(12);
  assert(characterModel.readUInt32LE(8) === characterModel.length && characterBinAt + 8 <= characterModel.length && characterModel.readUInt32LE(characterBinAt + 4) === 0x004e4942
    && characterBinAt + 8 + characterModel.readUInt32LE(characterBinAt) === characterModel.length, 'ロビーの住人のモデルのファイルが、途中で切れているか、形式に合っていません: character/hiyori.vrm');
  const characterJson = JSON.parse(characterModel.toString('utf8', 20, characterBinAt));
  assert(characterJson.buffers?.length === 1 && characterJson.buffers[0].uri === undefined && characterJson.buffers[0].byteLength <= characterModel.readUInt32LE(characterBinAt), 'ロビーの住人のモデルは、データをすべてファイルの中に持っている必要があります');
  const characterImages = (characterJson.images ?? []).map((image) => image.uri);
  assert(characterImages.length > 0 && characterJson.images.every((image) => image.bufferView === undefined && typeof image.uri === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/.test(image.uri)), 'ロビーの住人のモデルは、画像をすべて別のWebPファイルとして指している必要があります');
  assert(characterJson.extensions?.VRMC_vrm?.meta?.authors?.length > 0 && characterJson.extensions.VRMC_vrm.meta.licenseUrl, 'ロビーの住人のモデルに、利用条件のメタ情報がありません');
  // Tools that make a model leave notes in it. Nothing in it, neither a value nor the name of a field, may read
  // like a place on somebody's machine (the same test as build-web.mjs, which takes such notes out).
  const localPath = /(?:^|[^A-Za-z])[A-Za-z]:[\\/]|^\\\\|^~[\\/]|file:|[\\/](?:Users|home|mnt|media|Volumes|private|tmp|var)[\\/]/i;
  const namesPlace = (value) => (typeof value === 'string' ? localPath.test(value)
    : Array.isArray(value) ? value.some(namesPlace)
      : Boolean(value) && typeof value === 'object' && Object.entries(value).some(([key, item]) => localPath.test(key) || namesPlace(item)));
  assert(!namesPlace(characterJson), 'ロビーの住人のモデルに、制作した端末のファイルパスが残っています。prototypes/playground-character/tools/build-web.mjsで作り直してください');
  const characterFiles = ['hiyori.vrm', ...new Set(characterImages)];
  assert.deepEqual(await walk(characterDirectory), [...characterFiles].sort(), 'ロビーの住人のフォルダにあるファイルが、モデルとモデルが指す画像に一致しません');
  const lobbyCharacter = new Map();
  for (const name of characterFiles) lobbyCharacter.set(`lobby/assets/character/${name}`, await fs.readFile(path.join(characterDirectory, name)));
  const lobbyFixed = ['lobby/index.html', 'lobby/assets/lobby.json', 'lobby/assets/favicon.svg', 'lobby/assets/og-image.jpg'];
  for (const name of [...lobbyFixed, ...lobbySpace.keys(), ...lobbyCharacter.keys()]) assert(files.includes(name), `ロビーの配信ファイルがありません: ${name}`);
  assert((await fs.readFile(path.join(dist, 'lobby/assets/favicon.svg'))).equals(await fs.readFile(path.join(root, 'public/favicon.svg'))), 'ロビーのファビコンが元ファイルと一致しません');
  assert((await fs.readFile(path.join(dist, 'lobby/assets/og-image.jpg'))).equals(await fs.readFile(path.join(root, 'prototypes/playground-lobby/og-image.jpg'))), 'ロビーの共有用の画像が元ファイルと一致しません');
  // Share previews need absolute addresses: every picture they name must be one that is delivered.
  for (const page of ['index.html', 'lobby/index.html']) {
    const [, image] = (await fs.readFile(path.join(dist, page), 'utf8')).match(/<meta property="og:image" content="([^"]+)"/) ?? [];
    assert(image?.startsWith(`${SITE}/`) && files.includes(image.slice(SITE.length + 1)), `共有用の画像が配信物にありません: ${page}`);
  }
  // The photographs of the lobby on the home page (src/assets), byte for byte under a hashed name.
  const pagePhotos = new Map();
  for (const file of await fs.readdir(path.join(root, 'src/assets'))) {
    const built = files.filter((name) => new RegExp(`^assets/${file.replace('.webp', '')}-[\\w-]+\\.webp$`).test(name));
    assert(file.endsWith('.webp') && built.length === 1, `トップページの写真が配信物に1つずつありません: ${file}`);
    pagePhotos.set(built[0], await fs.readFile(path.join(root, 'src/assets', file)));
  }

  const lobbyData = JSON.parse(await fs.readFile(path.join(dist, 'lobby/assets/lobby.json'), 'utf8'));
  const listedIds = new Set(compiled.projects.filter((project) => project.visibility === 'public').map((project) => project.id));
  for (const work of lobbyData.works) assert(listedIds.has(work.id), `一覧に出していない作品がロビーのデータに含まれています: ${work.id}`);
  // Every hour and scene the lobby can show as a still needs its three sizes: full, small, and the tile of the settings.
  for (const still of lobbyData.stills ?? []) {
    for (const suffix of ['', '-s', '-t']) assert(files.includes(`lobby/assets/stills/${still}${suffix}.webp`), `ロビーの静止画がありません: stills/${still}${suffix}.webp`);
  }
  const lobbyMedia = new Map();
  for (const work of lobbyData.works) {
    if (!work.image) continue;
    const bytes = expected.media.get(work.image.src.replace(/^assets\//, ''));
    assert(bytes, `ロビーの作品画像が検証済みの画像ではありません: ${work.image.src}`);
    lobbyMedia.set(`lobby/${work.image.src}`, bytes);
  }
  const lobbyTopics = new Set(lobbyData.topics.flatMap((topic) => [`lobby/${topic.image}`, `lobby/${topic.imageSmall}`]));
  for (const name of lobbyTopics) assert(/^lobby\/assets\/topics\/[a-z0-9-]+\.webp$/.test(name), `ロビーのトピック画像の場所が正しくありません: ${name}`);
  for (const name of [...lobbyMedia.keys(), ...lobbyTopics]) assert(files.includes(name), `ロビーのデータが指す画像がありません: ${name}`);
  // The pictures of the lobby's dock (and of the two pages that left it, Lab and Media) are bundled from its source,
  // byte for byte, under a hashed name.
  const lobbyIconDirectory = path.join(root, 'prototypes/playground-lobby/src/nav-icons');
  const lobbyIcons = new Map();
  for (const entry of ['games', 'tools', 'x', 'youtube', 'profile', 'settings', 'lab', 'media']) {
    const file = `${entry}.webp`;
    const bytes = await fs.readFile(path.join(lobbyIconDirectory, file));
    const built = files.filter((name) => new RegExp(`^lobby/assets/${entry}-[\\w-]+\\.webp$`).test(name));
    assert(built.length === 1, `ロビーのナビアイコンが配信物に1つずつありません: ${file}`);
    lobbyIcons.set(built[0], bytes);
  }
  // The lobby's music is bundled the same way: the tracks its list names (bgm/tracks.json), and no other file.
  const bgmDirectory = path.join(root, 'prototypes/playground-lobby/bgm');
  const bgmList = JSON.parse(await fs.readFile(path.join(bgmDirectory, 'tracks.json'), 'utf8'));
  const bgmIds = bgmList.groups.flatMap((group) => group.tracks);
  assert(bgmIds.every((id) => /^[a-z]+(?:-[a-z]+)*-[1-9]$/.test(id)) && new Set(bgmIds).size === bgmIds.length, 'ロビーのBGMの一覧に、形式の違うIDか重複があります');
  assert(bgmIds.includes(bgmList.default), `ロビーのBGMの既定の曲が一覧にありません: ${bgmList.default}`);
  assert.deepEqual(await walk(bgmDirectory), [...bgmIds.map((id) => `${id}.mp3`), 'tracks.json'].sort(), 'ロビーのBGMのフォルダにあるファイルが、一覧の曲と一致しません');
  // A track may have a loop: the moments (in seconds) from which and to which the lobby's playing goes back. The file
  // of such a track is cut for its loop by the lobby's scripts/bgm.mjs and ends 0.1 seconds after the loop does. A
  // loop that was changed without making the file again would be heard as a break every time the track goes round.
  assert(bgmList.loops && typeof bgmList.loops === 'object', 'ロビーのBGMの一覧に、ループの欄（loops）がありません');
  for (const [id, loop] of Object.entries(bgmList.loops)) {
    assert(bgmIds.includes(id), `ロビーのBGMのループが、一覧にない曲に付いています: ${id}`);
    assert(['start', 'end', 'fade'].every((key) => Number.isFinite(loop[key])) && loop.fade > 0 && loop.start - 0.1 - loop.fade >= 0 && loop.end - 0.2 - loop.fade > loop.start,
      `ロビーのBGMのループの値が正しくありません: ${id}`);
    const beyond = mp3Seconds(await fs.readFile(path.join(bgmDirectory, `${id}.mp3`))) - (loop.end + 0.1);
    assert(beyond >= 0 && beyond <= 0.08, `ロビーのBGMのファイルが、一覧のループに合わせて作られていません。ロビーのscripts/bgm.mjsで作り直してください: ${id}.mp3`);
  }
  const lobbyBgm = new Map();
  for (const id of bgmIds) {
    const built = files.filter((name) => new RegExp(`^lobby/assets/${id}-[\\w-]+\\.mp3$`).test(name));
    assert(built.length === 1, `ロビーのBGMが配信物に1つずつありません: ${id}.mp3`);
    lobbyBgm.set(built[0], await fs.readFile(path.join(bgmDirectory, `${id}.mp3`)));
  }
  // The lobby's short sounds, its air and the steps of its resident, the same way: the sounds its list names
  // (sound/sounds.json), and no other file. A layer of the air goes round between the two moments of its loop, and its file, made by the lobby's
  // scripts/sound.mjs, is one turn of the sound with as much as `loop.start` before it and after it.
  const soundDirectory = path.join(root, 'prototypes/playground-lobby/sound');
  const soundList = JSON.parse(await fs.readFile(path.join(soundDirectory, 'sounds.json'), 'utf8'));
  const soundNames = [
    ...Object.keys(soundList.ui).map((name) => `ui-${name}`),
    ...Object.keys(soundList.boot.sounds).map((name) => `boot-${name}`),
    ...Object.keys(soundList.air).map((name) => `air-${name}`),
    ...Object.keys(soundList.step).map((name) => `step-${name}`),
  ];
  assert(soundNames.every((name) => /^[a-z]+(?:-[a-z]+)*$/.test(name)) && new Set(soundNames).size === soundNames.length, 'ロビーの音の一覧に、形式の違う名前か重複があります');
  assert.deepEqual(await walk(soundDirectory), [...soundNames.map((name) => `${name}.mp3`), 'sounds.json'].sort(), 'ロビーの音のフォルダにあるファイルが、一覧の音と一致しません');
  for (const kind of ['full', 'short']) {
    for (const [moment, steps] of Object.entries(soundList.boot[kind])) {
      assert(steps.every(([name, after]) => Object.hasOwn(soundList.boot.sounds, name) && Number.isFinite(after) && after >= 0), `ロビーの起動の音の並びが正しくありません: boot.${kind}.${moment}`);
    }
  }
  for (const [track, shift] of Object.entries(soundList.keys)) {
    assert(bgmIds.includes(track) && Number.isInteger(shift), `ロビーの音の高さの調整が、一覧にない曲に付いているか、整数ではありません: ${track}`);
  }
  for (const [name, { loop }] of Object.entries(soundList.air)) {
    assert(['start', 'end'].every((key) => Number.isFinite(loop?.[key])) && loop.start > 0 && loop.end > loop.start, `ロビーの環境音のループの値が正しくありません: ${name}`);
    const beyond = mp3Seconds(await fs.readFile(path.join(soundDirectory, `air-${name}.mp3`))) - (loop.end + loop.start);
    assert(beyond >= 0 && beyond <= 0.08, `ロビーの環境音のファイルが、一覧のループに合わせて作られていません。ロビーのscripts/sound.mjsで作り直してください: air-${name}.mp3`);
  }
  const lobbySound = new Map();
  for (const name of soundNames) {
    const built = files.filter((file) => new RegExp(`^lobby/assets/${name}-[\\w-]+\\.mp3$`).test(file));
    assert(built.length === 1, `ロビーの音が配信物に1つずつありません: ${name}.mp3`);
    lobbySound.set(built[0], await fs.readFile(path.join(soundDirectory, `${name}.mp3`)));
  }
  for (const kind of ['js', 'css']) {
    assert(files.some((name) => new RegExp(`^lobby/assets/[^/]+\\.${kind}$`).test(name)), `ロビーの${kind.toUpperCase()}成果物がありません`);
  }

  for (const name of files) {
    const permitted = name === 'index.html' || name === '_headers' || name === 'sitemap.xml' || siteAssets.includes(name)
      || /^assets\/[^/]+\.(?:js|css|woff2)$/.test(name) || expectedMedia.has(name)
      || pagePhotos.has(name) || lobbyFixed.includes(name) || lobbySpace.has(name) || lobbyCharacter.has(name) || lobbyMedia.has(name)
      || /^lobby\/assets\/[^/]+\.(?:js|css|woff2)$/.test(name) || lobbyTopics.has(name) || lobbyIcons.has(name) || lobbyBgm.has(name) || lobbySound.has(name);
    assert(permitted, `許可していない配信ファイルです: ${name}`);
    const bytes = await fs.readFile(path.join(dist, name));
    const exact = expectedMedia.get(name) ?? pagePhotos.get(name) ?? lobbySpace.get(name) ?? lobbyCharacter.get(name) ?? lobbyMedia.get(name) ?? lobbyIcons.get(name) ?? lobbyBgm.get(name) ?? lobbySound.get(name);
    if (exact) {
      assert(bytes.equals(exact), `配信ファイルが検証済みの内容と一致しません: ${name}`);
      continue;
    }
    const text = bytes.toString('utf8');
    assert(!/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/.test(text), `秘密鍵形式の内容が含まれています: ${name}`);
    assert(!/[#@]\s*sourceMappingURL\s*=/.test(text), `配信物にソースマップ参照があります: ${name}`);
    for (const value of forbiddenUrls) {
      assert(!text.includes(value) && !text.includes(JSON.stringify(value)), `停止中または非掲載の起動URLが配信物に含まれています: ${name}`);
    }
    for (const value of hiddenText) {
      assert(!text.includes(JSON.stringify(value)), `非掲載作品の本文が配信物に含まれています: ${name}`);
    }
    if (name.endsWith('.css')) assert(!/url\(\s*["']?data:/i.test(text), `CSPで読み込めないdata: URLがCSSに含まれています: ${name}`);
  }
  assert(files.some((name) => /^assets\/[^/]+\.js$/.test(name)), 'アプリのJavaScript成果物がありません');
  const sourceHeaders = await fs.readFile(path.join(root, 'public/_headers'));
  assert((await fs.readFile(path.join(dist, '_headers'))).equals(sourceHeaders), '_headersが配信成果物へ正しくコピーされていません');
  console.log(`配信物検証成功: ${compiled.projects.length}作品、${actualMedia.length}画像、${files.length}ファイル`);
}

verifyDist().catch((error) => {
  console.error(`配信物検証失敗: ${error.message}`);
  process.exitCode = 1;
});
