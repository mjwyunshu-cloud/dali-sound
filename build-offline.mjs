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
const {game} = prepareGame(snapshot, fragment, {bridge:read('offline-frame.html'), bundled:true});
writeFileSync(output, game, {flag:'wx'});
console.log(output + ' · ' + game.length.toLocaleString() + ' bytes');
