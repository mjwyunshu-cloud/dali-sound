import { readFileSync } from 'node:fs';
import { localFile } from './settings.mjs';

function image(file, alt) {
  return '<img alt="' + alt + '" src="data:image/webp;base64,' + readFileSync(localFile(file)).toString('base64') + '">';
}
function card(title, content) {
  return Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + title + '</title><style>*{box-sizing:border-box}html{background:#ece5d5;color:#2f302d}body{max-width:44rem;margin:4vh auto;padding:1rem;font:16px/1.65 system-ui}main{background:#fffaf0;border:1px solid #bcae98;padding:clamp(18px,4vw,36px)}h1,h2,legend{font:normal 2em/1.2 KaiTi,STKaiti,serif}h2,legend{font-size:1.3em}img{display:block;max-width:100%;width:auto;height:9rem;object-fit:contain;margin:1em auto}li{margin:.6em 0}.fold{display:grid;grid-template-columns:1fr 1fr}.fold section{padding:10px}.fold section+section{border-left:1px dashed #ac9b83}label{display:block;margin:10px 0}input{width:100%;font:inherit;color:inherit;background:transparent;border:0;border-bottom:1px solid #aa9a84;border-radius:0}small{color:#615646}@media print{html,main{background:white}body{max-width:none;margin:0}}</style>' +
    '<main>' + content + '</main></html>');
}
export const catalog = new Map([
  ['rushan', { experience: '烤乳扇', title: '玫瑰烤乳扇 · 摊位纪念卡', label: '下载乳扇纪念卡', name: '玫瑰烤乳扇纪念卡.html',
    bytes: card('玫瑰烤乳扇', '<small>大理声场 · 1986 老街</small><h1>奶奶的玫瑰烤乳扇</h1>' +
      image('玫瑰乳扇.webp', '完成的玫瑰烤乳扇') +
      '<ol><li>上火。挑一片薄乳扇，放到炭炉上烤软。</li><li>翻面。边缘开始起泡时，翻出另一面的金斑。</li><li>抹糖。把玫瑰花糖抹在乳扇中间。</li><li>绕签。趁软卷上竹签，把花糖裹进里头。</li></ol><label>掌炉人<input aria-label="掌炉人" maxlength="32"></label>') }],
  ['dye', { experience: '扎染摊', title: '三花扎染 · 六道工序收藏卡', label: '下载扎染工序卡', name: '三花扎染工序卡.html',
    bytes: Buffer.from(readFileSync(localFile('扎染工序卡.html'), 'utf8').replace('src="三花扎染章.png"',
      'src="data:image/png;base64,' + readFileSync(localFile('三花扎染章.png')).toString('base64') + '"')) }],
  ['pawn', { experience: '大集混音台', title: '声音当铺 · 可打印的对折信物卡', label: '下载对折信物卡', name: '声音当铺对折信物卡.html',
    bytes: card('声音当铺 · 对折信物卡', '<small>大理声场 · 声音当铺</small><h1>我的声音信物</h1>' +
      '<div class="fold"><section>' + image('信物正面.webp', '苍山蓝纹金波圆章正面') +
      '<label>我典当的声音<input aria-label="我典当的声音" maxlength="60"></label><label>制作人<input aria-label="制作人" maxlength="32"></label></section><section>' +
      image('信物背面.webp', '声音信物背面') +
      '<label>我的声部<input aria-label="我的声部" maxlength="80"></label><label>速度 · BPM<input aria-label="速度 BPM" maxlength="4" inputmode="numeric"></label></section></div>' +
      '<small>填好后打印，沿中线向后对折。</small>') }],
]);
