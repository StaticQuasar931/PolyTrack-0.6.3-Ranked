import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(new URL('./verifier/package.json',import.meta.url));
const {chromium}=require('playwright');
const source=await readFile(new URL('../polytrack_062_patch.js',import.meta.url),'utf8');
const start=source.indexOf('  let trackLeaderboardSpaceHeld=false;');
const end=source.indexOf('  function shortcutDigit(',start);
assert.ok(start>0&&end>start);
let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});});
after(async()=>{await browser?.close();});

async function fixture(t,event=false){
  const page=await browser.newPage();t.after(()=>page.close());await page.route('**/*',route=>route.abort());
  await page.setContent(`<section class="track-info-ui" hidden><aside class="side-panel"><button class="play" id="wrongPlay">Play hidden track</button></aside></section>
    <section class="track-info-ui" id="track"><div class="leaderboard-ui ${event?'sq-event-board':''}">
    <div class="container"><button class="main selected" aria-pressed="true"><span>Racer</span></button></div>
    <button id="filters">Filters</button></div><aside class="side-panel"><button class="play" id="play">Play</button><button id="watch">Watch</button></aside>
    <input id="search"><textarea></textarea><select><option>First</option><option>Second</option></select><div contenteditable="true">Edit</div></section>`);
  await page.evaluate(code=>{
    window.counts={play:0,wrong:0,row:0,watch:0,filters:0,legacy:0};
    const row=document.querySelector('button.main');
    row.onclick=()=>{counts.row++;row.classList.toggle('selected');};
    // Reproduce both browser activation and a target-level custom key handler.
    row.addEventListener('keydown',event=>{if(event.key===' '){counts.legacy++;row.click();}});
    row.addEventListener('keyup',event=>{if(event.key===' '){counts.legacy++;row.click();}});
    document.getElementById('play').onclick=()=>{counts.play++;if(window.hideOnPlay)document.getElementById('track').hidden=true;};
    document.getElementById('wrongPlay').onclick=()=>counts.wrong++;
    for(const id of ['watch','filters'])document.getElementById(id).onclick=()=>counts[id]++;
    const visible=node=>!!node?.isConnected&&node.getClientRects().length>0;
    const api=new Function('isElementVisible',code+';return {handle:handleTrackLeaderboardPlayShortcut,reset:()=>{trackLeaderboardSpaceHeld=false;}};')(visible);
    window.addEventListener('keydown',api.handle,true);window.addEventListener('keyup',api.handle,true);
    window.addEventListener('blur',api.reset);
  },source.slice(start,end));
  return page;
}

for(const event of [false,true])test(`${event?'event':'normal'} racer focus: Space plays once without changing selections; Enter toggles the racer`,async t=>{
  const page=await fixture(t,event);await page.locator('button.main').focus();await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(()=>counts),{play:1,wrong:0,row:0,watch:0,filters:0,legacy:0});
  assert.equal(await page.locator('button.main').evaluate(row=>row.classList.contains('selected')),true);
  await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>counts.row),1);
  await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>counts.play),2);
  assert.equal(await page.evaluate(()=>counts.row),1);
});

test('Space follows the visible board when the outgoing picker still holds focus',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{
    const picker=document.createElement('div');
    picker.className='track-selection-ui';
    picker.innerHTML='<div class="track"><button><span class="track-title">Summer 1</span></button></div>';
    document.body.append(picker);
    const card=picker.querySelector('button');
    card.onclick=()=>counts.wrong++;
    card.focus();
  });
  await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(()=>[counts.play,counts.wrong]),[0,1]);
  await page.evaluate(()=>document.querySelector('.track-selection-ui').classList.add('hidden'));
  await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(()=>[counts.play,counts.wrong]),[1,1]);
});

test('saved practice preview: heading or retiring card plays once, deliberate Back still activates Back',async t=>{
  const page=await fixture(t,true);
  await page.evaluate(()=>{
    const board=document.querySelector('#track .leaderboard-ui');
    board.classList.add('sq-active-preview');
    board.insertAdjacentHTML('afterbegin','<h3 tabindex="-1">Practice only</h3><button class="back">Back</button>');
    board.querySelector('button.back').onclick=()=>counts.back=(counts.back||0)+1;
    document.body.insertAdjacentHTML('beforeend','<section class="track-selection-ui hidden"><button class="sq-event-card">Weekly</button></section>');
    const card=document.querySelector('.sq-event-card');
    card.onclick=()=>counts.wrong++;
    card.focus();
  });
  await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(()=>[counts.play,counts.wrong]),[1,0]);
  await page.locator('#track h3').focus();
  await page.keyboard.down('Space');await page.keyboard.down('Space');await page.keyboard.up('Space');
  assert.equal(await page.evaluate(()=>counts.play),2);
  await page.locator('button.back').focus();await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(()=>[counts.play,counts.back,counts.wrong]),[2,1,0]);
});

test('held Space cannot launch repeatedly or activate a racer on keyup after Play changes screens',async t=>{
  const page=await fixture(t);await page.evaluate(()=>{hideOnPlay=true;});await page.locator('button.main').focus();
  await page.keyboard.down('Space');await page.keyboard.down('Space');await page.keyboard.up('Space');
  assert.deepEqual(await page.evaluate(()=>counts),{play:1,wrong:0,row:0,watch:0,filters:0,legacy:0});
});

test('a held Space after window blur cannot toggle a racer or launch again',async t=>{
  const page=await fixture(t);await page.locator('button.main').focus();
  await page.keyboard.down('Space');await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await page.keyboard.down('Space');await page.keyboard.up('Space');
  assert.deepEqual(await page.evaluate(()=>counts),{play:1,wrong:0,row:0,watch:0,filters:0,legacy:0});
});

test('disabled or loading Play does not toggle racers instead',async t=>{
  const page=await fixture(t);
  for(const state of ['disabled','aria-disabled','hidden']){
    await page.evaluate(state=>{const play=document.getElementById('play');play.disabled=state==='disabled';play.hidden=state==='hidden';play.setAttribute('aria-disabled',String(state==='aria-disabled'));},state);
    await page.locator('button.main').focus();await page.keyboard.press('Space');
  }
  assert.deepEqual(await page.evaluate(()=>counts),{play:0,wrong:0,row:0,watch:0,filters:0,legacy:0});
});

test('releasing Space cannot confirm a replay dialog opened by Play',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{
    document.getElementById('play').onclick=()=>{
      counts.play++;
      const dialog=document.createElement('dialog');dialog.innerHTML='<button>Continue</button>';
      dialog.firstElementChild.onclick=()=>counts.legacy++;
      document.body.append(dialog);dialog.showModal();dialog.firstElementChild.focus();
    };
  });
  await page.locator('button.main').focus();await page.keyboard.down('Space');await page.keyboard.up('Space');
  assert.equal(await page.locator('dialog[open]').count(),1);
  assert.equal(await page.evaluate(()=>counts.play),1);assert.equal(await page.evaluate(()=>counts.legacy),0);
  await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>counts.legacy),1);
});

test('typing, modifiers, Overall, dialogs and other focused buttons keep their normal behavior',async t=>{
  const page=await fixture(t);
  for(const selector of ['input','textarea','[contenteditable]']){await page.locator(selector).focus();await page.keyboard.press('Space');}
  assert.equal(await page.locator('input').inputValue(),' ');
  for(const id of ['watch','filters']){await page.locator('#'+id).focus();await page.keyboard.press('Space');}
  assert.equal(await page.evaluate(()=>counts.watch),1);assert.equal(await page.evaluate(()=>counts.filters),1);
  await page.locator('button.main').focus();await page.keyboard.press('Control+Space');
  assert.equal(await page.evaluate(()=>counts.play),0);
  for(const markup of ['<dialog open><button>Continue</button></dialog>','<section role="dialog" aria-modal="true"><button>Continue</button></section>','<section id="overallLeaderboardPanel"><button>Continue</button></section>']){
    await page.evaluate(markup=>{const host=document.createElement('div');host.id='modalHost';host.innerHTML=markup;document.body.append(host);},markup);
    await page.locator('#modalHost button').focus();await page.keyboard.press('Space');
    assert.equal(await page.evaluate(()=>counts.play),0);await page.locator('#modalHost').evaluate(host=>host.remove());
  }
  await page.locator('input').evaluate(input=>input.blur());await page.keyboard.press('Space');
  assert.equal(await page.evaluate(()=>counts.play),1);
});

test('capture listeners are installed before bubble shortcuts and reset held keys on blur',()=>{
  assert.match(source,/window\.addEventListener\('keydown',handleTrackLeaderboardPlayShortcut,true\)/);
  assert.match(source,/window\.addEventListener\('keyup',handleTrackLeaderboardPlayShortcut,true\)/);
  assert.match(source,/window\.addEventListener\('blur',\(\)=>\{trackLeaderboardSpaceHeld=false;nearbyGhostKeyHeld='';\}\)/);
});
