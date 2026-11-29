import {readFileSync, writeFileSync} from 'node:fs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const shell = read('game/scene.html');
const snapshot = shell.replace(/<!-- DALI_ASSET:([a-z-]+) -->/g, (_, id) => {
  if (id === 'first-source') {
    return JSON.stringify(read('game/first-source.html')).replaceAll('<', '\\u003c');
  }
  return read('game/' + id + '.json');
});
writeFileSync(new URL('第三幕快照.html', import.meta.url), snapshot);
