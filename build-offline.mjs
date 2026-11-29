import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { prepareGame } from './entrances.mjs';
import { catalog } from './cards.mjs';

const [input, coinPng, output] = process.argv.slice(2);
if (!input || !coinPng || !output || resolve(input) === resolve(output))
  throw Error('需要提供三幕合辑、稻米币 PNG 和一个新的 HTML 输出路径。');
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
let snapshot = readFileSync(input, 'utf8');
// Preserve the normal opening. An explicit chapter link is also useful during demonstrations.
const originalLaunch = '  switchAct(1);\n}\n</script>';
if (snapshot.includes(originalLaunch)) {
  snapshot = snapshot.replace(originalLaunch, "  switchAct(Number(location.hash.match(/^#act([123])$/)?.[1] || 1));\n}\n</script>");
}
const art = 'data:image/png;base64,' + readFileSync(coinPng).toString('base64');
const cards = Object.fromEntries([...catalog].map(([key, product]) => [key, {
  name: product.name, url: 'data:text/html;charset=utf-8;base64,' + product.bytes.toString('base64'),
}]));
const fragment = read('share.html').replace('https://xjdao.xyz/compose', 'https://xjdao.net/compose') +
  '<script type="application/json" id="offline-collection">' + JSON.stringify(cards) + '</script>' +
  read('offline-gate.html').replace('__RICE_IMAGE__', () => art);
// A cold network visit can take time to receive the embedded sound and art.
const loadingNotice = `<div id="dali-loading-notice" hidden role="status" style="position:fixed;inset:0;z-index:9999;background:#111519;color:#f2ead7;text-align:center;align-content:center;font-family:serif">
  <strong style="display:block;font-size:clamp(30px,6vw,52px);font-weight:400;letter-spacing:.12em">大理声场</strong>
  <span style="display:block;margin-top:1em;font-size:16px">正在载入街景与声音…</span>
</div>
<script>
  (() => {
    const notice = document.getElementById('dali-loading-notice');
    if (location.protocol === 'https:' || location.protocol === 'http:') notice.hidden = false;
    document.addEventListener('DOMContentLoaded', () => notice.remove(), {once:true});
  })();
</script>`;
snapshot = snapshot.replace('<body>', () => '<body>' + loadingNotice);
const {game} = prepareGame(snapshot, fragment, {bridge:read('offline-frame.html'), bundled:true});
writeFileSync(output, game, {flag:'wx'});
console.log(output + ' · ' + game.length.toLocaleString() + ' bytes');
