// Adapt the standalone project's actual workshop entry points while building the preview in memory.
// The street and pawnshop are public. Admission loads the selected workshop or mixer audio.
function replaceOnce(text, from, to) {
  const at = text.indexOf(from);
  if (at < 0 || text.indexOf(from, at + from.length) >= 0)
    throw Error('合辑的交互入口已变更，请核对 ' + from.slice(0, 75));
  return text.slice(0, at) + to + text.slice(at + from.length);
}

export function prepareGame(snapshot, fragment, { bridge = '', bundled = false, coverAccount = '' } = {}) {
  const controllers = new Map();
  const firstEntry = bundled ? 'window.fileRiceEntry' : 'parent.daliEntrance.open';
  const dyeListeners = "stall.addEventListener('click',openShop);\n  $('dye-shortcut').addEventListener('click',openShop);";
  const rushanListener = "$('rushan-enter').addEventListener('click', e => open(e.currentTarget));";
  function extractFirst(first) {
    const frameBridge = bundled ? bridge : `<script>
      window.onPaidReplay = (button, item, restart) => button.addEventListener('click', () => parent.daliEntrance.open(item, window, restart));
    </script>`;
    const links = `<nav id="market-exits" aria-label="去下一处">
      <button type="button" id="market-mix">去混音台 · 1 枚</button>
      <button type="button" id="market-pawn">免费逛当铺</button>
    </nav>`;
    const exitStyle = `<style>
      #market-exits{display:none;justify-self:end;align-items:center;gap:10px}
      body.started:has(#scene-area[data-year="2046"]) #market-exits{display:flex}
      #market-exits button{min-height:40px;padding:3px 0;border:0;border-bottom:1px solid #bda67d;color:var(--ink);background:transparent;font:400 clamp(13px,1.2vw,17px) var(--hand)}
      @media(max-width:850px){#market-exits{flex-direction:column;align-items:flex-end;gap:0}#market-exits button{min-height:30px}}
    </style>`;
    let shell = replaceOnce(first, '</head>', exitStyle + frameBridge + '</head>');
    if (coverAccount) {
      const coverCard = '<div class="welcome-card">';
      shell = replaceOnce(shell, coverCard, coverAccount + '\n' + coverCard);
    }
    shell = replaceOnce(shell, '<button type="button" id="market-mix">去混音台 <span aria-hidden="true">→</span></button>', links);
    shell = replaceOnce(shell, '>试试大集混音台</button>', '>试试大集混音台 · 1 枚</button>');
    shell = replaceOnce(shell, "const marketMix = $('market-mix');",
      "const marketMix = $('market-mix');\n$('market-pawn').addEventListener('click', () => parent.postMessage({type:'dali-market-pawn'}, '*'));");
    return shell.replace(/<script>([\s\S]*?)<\/script>/g, (tag, code) => {
      if (code.includes(dyeListeners)) {
        let controller = replaceOnce(code, dyeListeners, 'window.openPaidDye = button => openShop({currentTarget:button});');
        {
          controller = replaceOnce(controller, "replay.addEventListener('click',()=>{step=0;progress=0;settle=1;grip=null;labels();redraw();surface.focus({preventScroll:true});});",
            `function resetDyeAttempt() {
              step=0; progress=0; settle=1; grip=null; snip=null; tipPosition=null; lastTie=1;
              labels(); redraw(); surface.focus({preventScroll:true});
            }
            window.onPaidReplay(replay, 'dye', resetDyeAttempt);`);
          controller = replaceOnce(controller, 'dialog.showModal();const ticket=++stamp;',
            'dialog.showModal(); resetDyeAttempt(); const ticket=++stamp;');
        }
        controllers.set('dye', controller);
        return (bundled ? '<script>' + controllers.get('dye') + '</script>' : '') + `<script>
          for (const id of ['dye-stall','dye-shortcut']) {
            document.getElementById(id).addEventListener('click', event => {
              const button = event.currentTarget;
              ${firstEntry}('dye', window, () => window.openPaidDye(button));
            });
          }
        </script>`;
      }
      if (code.includes('const rushanWorkshop =')) {
        let workshop = replaceOnce(code, 'const rushanWorkshop =', 'window.paidRushan =');
        workshop = replaceOnce(workshop, "$('rushan-again').addEventListener('click',", "window.onPaidReplay($('rushan-again'), 'rushan',");
        controllers.set('rushan', replaceOnce(workshop, rushanListener, ''));
        return (bundled ? '<script>' + controllers.get('rushan') + '</script>' : '') + `<script>
          const rushanWorkshop = {open(button) {
            ${firstEntry}('rushan', window, () => window.paidRushan.open(button));
          }};
          document.getElementById('rushan-enter').addEventListener('click', e => rushanWorkshop.open(e.currentTarget));
        </script>`;
      }
      return tag;
    });
  }

  const pack = /(<script type="application\/json" id="first-source">)([\s\S]*?)(<\/script>)/;
  let html = snapshot.replace(pack, (_, start, json, end) =>
    start + JSON.stringify(extractFirst(JSON.parse(json))).replaceAll('<', '\\u003c') + end);
  // Keep the existing third ticket identifier so paid receipts and return links still work.
  // The musicians and their audio are made available when that ticket opens Act II.
  const soundPack = /(<script type="application\/json" id="soundpack">)([\s\S]*?)(<\/script>)/;
  const packMatch = html.match(soundPack);
  if (!packMatch) throw Error('缺少混音台音轨');
  const sounds = JSON.parse(packMatch[2]);
  const tracks = {};
  for (const role of ['smith','cat','fox','bear','musician','rabbit']) {
    if (role in sounds) { tracks[role]=sounds[role]; delete sounds[role]; }
  }
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (tag, code) => {
    if (!code.includes('globalThis.makeMixerLoop =')) return tag;
    controllers.set('pawn', code + '\nObject.assign(engine.files,' + JSON.stringify(tracks) + ');');
    return bundled ? tag : '';
  });
  if (controllers.size !== 3) throw Error('无法定位混音台与两个摊位，请核对合辑版本。');
  if (!bundled) {
    html = html.replace(soundPack, (_, start, data, end) => start + JSON.stringify(sounds) + end);
    html = replaceOnce(html, "readPack('soundpack'), makeMixerLoop);",
      "readPack('soundpack'), (ctx,id) => globalThis.makeMixerLoop(ctx,id));");
  }
  html = replaceOnce(html, "  if(e.data?.type==='dali-market-mix' && state.act===1)",
    "  if(e.data?.type==='dali-market-pawn' && state.act===1) switchAct(3);\n  if(e.data?.type==='dali-market-mix' && state.act===1)");
  html = replaceOnce(html, "'← 回到混音台'", "'打开混音台 · 1 枚'");
  html = replaceOnce(html, "  switchAct(2);\n  render();\n  $('playback').focus({preventScroll:true});",
    "  switchAct(2, () => $('playback').focus({preventScroll:true}));");
  html = replaceOnce(html, 'function switchAct(act) {', `function switchAct(act, afterOpen) {
    if (act === 2 && state.act !== 2) {
      if (!state.act) enterAct(1);
      window.daliEntrance.open('pawn', window, () => { enterAct(2); afterOpen?.(); });
      return;
    }
    enterAct(act);
    afterOpen?.();
  }
  function enterAct(act) {`);
  html = replaceOnce(html, '<script>\nconst windowInvite', fragment + '\n<script>\nconst windowInvite');
  return { game: Buffer.from(html), controllers };
}
