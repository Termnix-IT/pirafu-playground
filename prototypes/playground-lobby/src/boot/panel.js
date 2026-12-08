// TRIAL (Phase 7.3.1). A strip of links for comparing the ways in, shown only with ?panel. It is a tool for
// looking at the sketches, not part of the lobby: nothing of it goes into the settings.
import './panel.css'

const query = new URLSearchParams(location.search)
const href = (set) => {
  const q = new URLSearchParams(query)
  for (const k in set) { if (set[k] === null) q.delete(k); else q.set(k, set[k]) }
  return '?' + q.toString().replace(/=(&|$)/g, '$1') + '#/'
}
const row = (name, key, options) => `<div><span>${name}</span>${options.map(([label, value, more]) =>
  `<a href="${href({ [key]: value, ...more })}"${(query.get(key) ?? null) === value ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</div>`

const el = document.createElement('nav')
el.id = 'boot-panel'
el.setAttribute('aria-label', '起動演出の比較')
el.innerHTML = [
  row('演出', 'boot', [['現行', null, { intro: query.get('intro') ?? 'full' }], ...'abcdefg'.split('').map((k) => [k.toUpperCase(), k])]),
  row('長さ', 'intro', [['全体', query.has('boot') ? null : 'full'], ['短縮', 'short']]),
  row('時刻', 't', [['いま', null], ['朝', '7.6'], ['昼', '12.5'], ['夕', '18.2'], ['夜', '22']]),
  row('3D', 'slow', [['そのまま', null], ['3秒遅れ', '3000']]),
  row('画質', 'quality', [['3D', null], ['静止画', 'still']]),
  row('壁', 'space', [['あり', null], ['なし', 'nowall'], ['ベンチもなし', 'nowallbench']]),
  '<div><button type="button">もう一度</button></div>',
].join('')
el.querySelector('button').addEventListener('click', () => location.reload())
document.body.appendChild(el)
