import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../tools/verifier/package.json',import.meta.url));
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const css=fs.readFileSync(new URL('./events.css',import.meta.url),'utf8');
const weekly=JSON.parse(fs.readFileSync(new URL('./kodub/current.json',import.meta.url),'utf8')).current;
const cover='data:image/webp;base64,'+fs.readFileSync(new URL('./kodub/'+weekly.coverUrl,import.meta.url)).toString('base64');
test('0.6.3 version navigation and event cards stay within desktop and portrait widths',async()=>{
 const browser=await chromium.launch({headless:true});
 try{const page=await browser.newPage();
 await page.route('**/*',route=>route.abort());
 await page.setContent(`<meta name=viewport content="width=device-width,initial-scale=1"><style>body{margin:0}.wrapper{display:grid;grid-template-columns:repeat(2,1fr);width:1150px}.community-track-versions{height:488px}.hidden{display:none}</style><div id="ui"><div class="track-selection-ui"><div class="tracks-container"><div class="wrapper"><section class="sq-featured-events sq-event-track-group"><h2 class="sq-featured-heading">Events</h2><div class="track track-of-the-week sq-kodub-weekly"><button class="button"><small class="sq-kodub-label">Kodub weekly</small><img class="cover" src="${cover}"><div class="track-of-the-week-info"><div class="title">going back in time</div><div class="time-remaining">17h remaining</div></div></button></div><button class="sq-events-entry">Events</button><div class="track sq-permanent-track"><button class="button"><div class="track-title"><p>Rolling Hills Racer</p></div><img class="thumbnail"><div class="record">00:19.993</div><small class="sq-permanent-note">Normal RP active / 1001 Event RP pending target</small></button></div><div class="sq-event-track-buttons"><button class="sq-event-card" data-event-kind="weekly"><div class="sq-event-record">No record</div><span class="sq-event-thumb"><span class="profile-track-image-frame"><img></span></span><span><small>Weekly event</small><strong>Test track</strong><span class="sq-event-card-details"><small class="sq-event-reward">Up to 500 Event RP</small><small class="sq-event-reset">Ends Sunday 13:00 Local</small></span></span></button><button class="sq-event-card" data-event-kind="daily"><div class="sq-event-record">No record</div><span class="sq-event-thumb"><span class="profile-track-image-frame"><img></span></span><span><small>Daily event</small><strong>Test track</strong><span class="sq-event-card-details"><small class="sq-event-reward">Up to 500 Event RP</small><small class="sq-event-reset">Ends Sunday 13:00 Local</small></span></span></button></div></section><div class="community-track-versions"><button class="button">0.6.3</button><button class="button">0.6.1</button></div><div class="community-track-group"><div class="track"><button class="button">Rolling Hills Racer</button></div></div></div></div></div></div>`);
 await page.addStyleTag({content:css});
 await page.locator('.sq-kodub-weekly>button>img').evaluate(image=>image.decode());
 for(const [width,height] of [[1366,768],[390,844],[956,440],[956,360],[390,844],[844,390],[768,1024],[639,460],[640,460],[641,460],[700,700],[701,700],[899,700],[900,700],[901,700],[1199,900],[1200,900],[1201,900],[1700,900],[1701,900],[2560,1279]]){
  await page.setViewportSize({width,height});
  const featured=await page.locator('.sq-featured-events').boundingBox();
  const nav=await page.locator('.community-track-versions').boundingBox();
  // Compact version strips now size to their contents, not the old fixed grid.
  if(width<=700||(width<=1500&&height<=820)){
   const buttons=await page.locator('.community-track-versions>.button').all();
   assert.equal(buttons.length,2);
   for(const button of buttons){
    const b=await button.boundingBox();
    assert(b.height>=44&&b.width>=44&&b.y>=nav.y-1&&b.y+b.height<=nav.y+nav.height+1,'Each version has a full tap target inside its strip');
   }
  }else assert.equal(nav.height,width>1000?160:136);
  assert(featured.y+featured.height<=nav.y);assert.equal(Math.round(nav.width),width);assert.equal(Math.round(featured.width),width-32);assert.equal(Math.round(featured.x),16);
  assert(featured.x+featured.width<=width+1,'Section must fit the page');
  const rects=[];for(const card of await page.locator('.sq-kodub-weekly,.sq-permanent-track,.sq-event-card').all())rects.push(await card.boundingBox());
  assert.equal(rects.length,4);for(const rect of rects){
   assert(rect.width>0&&rect.height>0,'Every event card has visible dimensions');
   assert(rect.x>=featured.x-1&&rect.x+rect.width<=featured.x+featured.width+1&&rect.y>=featured.y-1&&rect.y+rect.height<=featured.y+featured.height+1,'Every event card stays in the section');
  }
  const normalCards=rects.slice(1);
  for(let i=0;i<normalCards.length;i++)for(let j=i+1;j<normalCards.length;j++){
   const a=normalCards[i],b=normalCards[j];
   if(Math.abs(a.y-b.y)<=1){
    assert(Math.abs(a.width-b.width)<=1,'Normal cards sharing a row have equal widths: '+JSON.stringify({width,a,b}));
    assert(Math.abs(a.height-b.height)<=1,'Normal cards sharing a row have equal heights: '+JSON.stringify({width,a,b}));
   }
  }
  assert(rects[0].width>=Math.max(...normalCards.map(rect=>rect.width))-1,'Kodub card is at least as wide as supporting cards');
  if(normalCards.every(rect=>Math.abs(rect.y-rects[0].y)<=1))assert(rects[0].width>normalCards[0].width+1,'Kodub is wider in the four-card desktop row');
  for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){
   const x=rects[i],y=rects[j];
   assert(x.x+x.width<=y.x+1||y.x+y.width<=x.x+1||x.y+x.height<=y.y+1||y.y+y.height<=x.y+1,'Cards never overlap');
  }
  const titleBoxes=[];for(const e of await page.locator('.sq-permanent-track .track-title,.sq-event-card strong').all())titleBoxes.push(await e.boundingBox());
  assert.equal(titleBoxes.length,3);const titleOffset=titleBoxes[0].y-rects[1].y;for(const [index,box] of titleBoxes.entries())assert(Math.abs(box.y-rects[index+1].y-titleOffset)<=1,'Titles align within their cards');
  const rewardBoxes=[];for(const e of await page.locator('.sq-permanent-track .record,.sq-event-card .sq-event-record').all())rewardBoxes.push(await e.boundingBox());
  const thumbBoxes=[];for(const e of await page.locator('.sq-permanent-track .thumbnail,.sq-event-card .sq-event-thumb').all())thumbBoxes.push(await e.boundingBox());
  assert.equal(rewardBoxes.length,3);assert.equal(thumbBoxes.length,3);for(const [index,box] of rewardBoxes.entries()){assert(box.y>=thumbBoxes[index].y+thumbBoxes[index].height-1,'Record stays clear of its artwork');assert(box.y+box.height<=rects[index+1].y+rects[index+1].height+1,'Record row stays inside its card');}
  if(width>=1366)for(const rect of rects)assert(rect.x+rect.width<=width+1);
  const artwork=await page.locator('.sq-kodub-weekly>button>img').evaluate(image=>{
   const rect=image.getBoundingClientRect(),style=getComputedStyle(image);
   return {width:rect.width,height:rect.height,left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,fit:style.objectFit,position:style.objectPosition,nativeRatio:image.naturalWidth/image.naturalHeight};
  });
  const card=await page.locator('.sq-kodub-weekly>button').boundingBox();
  const info=await page.locator('.sq-kodub-weekly .track-of-the-week-info').boundingBox();
  assert(artwork.width>0&&artwork.height>0,'Artwork has visible width and height');
  assert(Math.abs(artwork.left-card.x)<1,'Artwork is flush with the left edge');
  const naturalAspectBox=width<=700&&height>=width||width>=600&&width<=1200&&height<=500&&width>height;
  assert.equal(artwork.fit,'contain','Complete artwork is never cropped at '+width+'x'+height);assert.equal(artwork.position,'50% 50%');
  // Contain preserves the artwork ratio, not necessarily its letterboxed element box.
  const fittedWidth=Math.min(artwork.width,artwork.height*artwork.nativeRatio);
  const fittedHeight=fittedWidth/artwork.nativeRatio;
  const left=artwork.left+(artwork.width-fittedWidth)/2,top=artwork.top+(artwork.height-fittedHeight)/2;
  const fitted={left,right:left+fittedWidth,top,bottom:top+fittedHeight};
  assert(Number.isFinite(artwork.nativeRatio)&&artwork.nativeRatio>0&&fittedWidth>0&&fittedHeight>0,'Decoded artwork has a valid natural aspect ratio');
  assert(Math.abs(fittedWidth/fittedHeight-artwork.nativeRatio)<.01,'Contained artwork retains its natural aspect ratio');
  assert(fitted.left>=artwork.left-1&&fitted.right<=artwork.right+1&&fitted.top>=artwork.top-1&&fitted.bottom<=artwork.bottom+1,'Complete fitted artwork stays within its image box');
  const stacked=info.y>=artwork.bottom-1;
  assert(artwork.top>=card.y-1&&artwork.bottom<=card.y+card.height+1,'Artwork stays inside card');
  if(stacked)assert(Math.abs(artwork.width-card.width)<1,'Stacked artwork uses full width');
  else {
   if(!naturalAspectBox)assert(Math.abs(artwork.bottom-card.y-card.height)<1,'Artwork fills full left-panel height');
   assert(Math.abs(artwork.right-info.x)<1,'Details sit flush beside artwork');
  }
  const tabs=await page.locator('.community-track-versions>.button').all();
  assert(Math.abs((await tabs[0].boundingBox()).width-(await tabs[1].boundingBox()).width)<=1/64,'Equal tab tracks differ by at most one Chromium layout unit');
  if(width>650)assert.equal(await page.locator('.community-track-versions').evaluate(e=>e.scrollWidth),await page.locator('.community-track-versions').evaluate(e=>e.clientWidth));
 }
 const decoration=await page.locator('.sq-kodub-weekly>button').evaluate(e=>({border:getComputedStyle(e).borderTopWidth,shadow:getComputedStyle(e).boxShadow}));
 assert.equal(decoration.border,'0px');assert.equal(decoration.shadow,'none');
 await page.locator('.community-track-group').evaluate(e=>e.classList.add('hidden'));
 assert.equal(await page.locator('.sq-event-card').first().isVisible(),true);
 // On phones the native engine scales the entire menu, including text in px.
 // Exercise that transform and the saved-time layout used by the live client.
 await page.locator('.sq-event-card[data-event-kind=weekly]').evaluate(card=>{
  card.querySelector('.sq-event-record').innerHTML='<time>01:23.456</time><small>Saved on this device</small>';
  card.querySelector('.sq-event-reward').outerHTML='<span class="sq-event-reward">Up to 500 Event RP</span>';
 });
 for(const [width,height] of [[1024,500],[844,390],[768,360],[568,320],[844,216]]){
  await page.setViewportSize({width,height});
  const check=await page.evaluate(({width,height})=>{
   const scale=height/800,ui=document.querySelector('#ui');
   ui.style.setProperty('--ui-scale-factor',scale);
   ui.style.transformOrigin='top left';
   ui.style.transform='scale('+scale+')';
   ui.style.width=width/scale+'px';
   ui.querySelector('.wrapper').style.width='100%';
   const group=ui.querySelector('.sq-featured-events');
   const card=group.querySelector('[data-event-kind=weekly]');
   const [time,status]=card.querySelector('.sq-event-record').children;
   const size=el=>parseFloat(getComputedStyle(el).fontSize)*scale;
   const titles=group.querySelectorAll('.sq-permanent-track .track-title p,.sq-event-card strong');
   return {
    title:Math.min(...Array.from(titles,size)),
    text:Math.min(size(status),size(card.querySelector('.sq-event-reset')),size(card.querySelector('.sq-event-reward'))),
    fits:[time,status].every(e=>e.scrollWidth<=e.clientWidth+1&&e.scrollHeight<=e.clientHeight+1)&&
     time.getBoundingClientRect().right<=status.getBoundingClientRect().left
   };
  },{width,height});
  const states=await page.locator('.sq-event-card[data-event-kind=weekly]').evaluate(card=>{
   const original=card.innerHTML;
   const scale=card.getBoundingClientRect().width/card.offsetWidth;
   const check=()=>{
    const box=card.getBoundingClientRect();
    const lines=Array.from(card.querySelectorAll('strong, small, .sq-event-reward, span:last-child > span:not(.sq-event-card-details)')).filter(el=>el.getClientRects().length);
    const rects=lines.map(el=>el.getBoundingClientRect()).sort((a,b)=>a.top-b.top);
    return lines.length>=2&&lines.every(el=>parseFloat(getComputedStyle(el).fontSize)*scale>=(el.matches('strong')?13.8:10.8)&&
      el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1)&&
      rects.every((r,i)=>r.top>=box.top-1&&r.bottom<=box.bottom+1&&r.left>=box.left-1&&r.right<=box.right+1&&
       (!i||rects[i-1].bottom<=r.top+1));
   };
   card.querySelector('strong').textContent='Roads Through The Snowy Mountain Pass';
   card.querySelector('.sq-event-reset').textContent='Resets Wednesday, December 16, 4:00 PM Local';
   const wrapped=check();
   card.innerHTML='<span class="sq-event-thumb"></span><div class="sq-event-record">No record</div><span><small>Weekly event</small><strong>Events unavailable</strong><span>Results offline</span><small>Open Events to retry</small></span>';
   const offline=check();
   card.innerHTML='<strong>Weekly event</strong><small>No active event available</small>';
   const missing=check();
   card.innerHTML=original;
   return {wrapped,offline,missing};
  });
  assert(states.wrapped&&states.offline&&states.missing,JSON.stringify({width,height,...states}));
  assert(check.title>=13.9&&check.text>=10.9&&check.fits,JSON.stringify({width,height,...check}));
 }
 }finally{await browser.close();}
});
