import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {startResponsiveServer} from './responsive-server.mjs';
import {RELEASE_INFO} from './release-info.mjs';

const require=createRequire(new URL('./verifier/package.json',import.meta.url));
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

test('locked Workshop previews keep the list, requirements and Save reachable', {timeout:120000},async()=>{
  const server=await startResponsiveServer();
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({serviceWorkers:'block',hasTouch:true,viewport:{width:1366,height:768}});
    await context.routeWebSocket('**/*',route=>route.close());
    await context.route('**/*',route=>route.request().method()==='GET'&&new URL(route.request().url()).origin===server.url?route.continue():route.abort());
    await context.addInitScript(info=>{
      localStorage.setItem('polytrack_v5_prod_startup_info',JSON.stringify({lastVersion:'0.6.3',isTutorialCompleted:true}));
      localStorage.setItem('polytrack-0.6.2-ranked-guide-seen-v1','1');
      localStorage.setItem('polytrack-site-update-ack-release-v1:'+info.number,'acknowledged');
      localStorage.setItem('polytrack-site-update-ack-v1:'+info.revision,'acknowledged');
    },RELEASE_INFO);
    const page=await context.newPage();
    const panel=page.locator('#car-workshop-panel');
    const launch=page.locator('.car-workshop-launcher:visible');
    const tab=id=>panel.locator('[data-category-tab="'+id+'"]');
    const roof=id=>panel.locator('[data-option-category="accessory"][data-workshop-option="'+id+'"]');
    const save=panel.locator('[data-use]');
    async function open(){
      await page.goto(server.url,{waitUntil:'commit'});
      await page.locator('#injectedRankingsBtn.ranked-ready:visible').waitFor({timeout:24000});
      const notice=page.locator('dialog[data-site-installed-snapshot][open]');
      if(await notice.isVisible())await notice.getByRole('button',{name:'OK',exact:true}).click();
      await page.getByRole('button',{name:'Garage',exact:true}).click();
      await launch.waitFor({timeout:15000});
    }
    await open();
    for(const [width,height] of [[568,320],[480,320],[568,256],[844,390],[320,480],[390,844],[1366,768]]){
      const size=width+'x'+height;
      await page.setViewportSize({width,height});
      await launch.tap();
      await tab('accessory').tap();
      await roof('crown').tap();
      assert(await save.isDisabled(),size+' must not equip a locked item');
      const layout=await panel.evaluate(el=>{
        const list=el.querySelector('[data-choices]').getBoundingClientRect();
        const footer=el.querySelector('footer'),button=el.querySelector('[data-use]');
        const rect=button.getBoundingClientRect(),selected=el.querySelector('[data-option-category="accessory"][data-workshop-option="crown"]').getBoundingClientRect();
        return {
          list:Math.round(list.height),selected:selected.top>=list.top-1&&selected.bottom<=list.bottom+1,
          save:button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)),
          footer:footer.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1,
          tabs:[...el.querySelectorAll('[data-category-tab]')].every(t=>t.scrollWidth<=t.clientWidth+2&&t.getBoundingClientRect().height>=28),
          explanations:(footer.textContent.match(/Podium crown/g)||[]).length
        };
      });
      assert(layout.list>=54&&layout.selected&&layout.save&&layout.footer&&layout.tabs&&layout.explanations===1,size+': '+JSON.stringify(layout));
      assert.match(await panel.locator('[data-item-status]').textContent(),/Podium crown: .*podium.*Preview only/i);
      await tab('finish').tap();
      assert.match(await panel.getByRole('status').filter({hasText:'Podium crown'}).textContent(),/Cannot save/);
      await tab('accessory').tap();
      await roof('none').tap();
      await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
      assert(await launch.evaluate(el=>el===document.activeElement));
    }
    await page.keyboard.press('Enter');
    await tab('sticker').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await tab('finish').getAttribute('aria-selected'),'true');
    await panel.locator('[data-option-category="finish"][data-workshop-option="satin"]').click();
    await page.setViewportSize({width:568,height:256});
    const key=async locator=>{await locator.focus();await page.keyboard.press('Enter');};
    const emblem=id=>panel.locator('[data-option-category="emblem"][data-workshop-option="'+id+'"]');
    await key(tab('accessory'));
    await key(roof('crown'));
    await key(tab('emblem'));
    await key(emblem('crest'));
    assert(await save.isDisabled());
    const notes=panel.locator('footer [role=status]');
    assert.match(await notes.textContent(),/Flat hood logo.*Podium crown/);
    await page.waitForFunction(()=>{
      const status=document.querySelector('#car-workshop-panel footer [role=status]');
      return status.tabIndex===0&&status.hasAttribute('aria-label')&&status.scrollHeight>status.clientHeight;
    },null,{timeout:3000});
    await panel.locator('[data-option-category="emblem"]').last().focus();
    await page.keyboard.press('Tab');
    assert(await notes.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('End');
    await page.waitForFunction(()=>{const el=document.activeElement;return el.scrollTop>0&&el.scrollTop+el.clientHeight>=el.scrollHeight;},null,{timeout:3000});
    const top=await notes.evaluate(el=>el.scrollTop);
    await page.evaluate(()=>document.documentElement.classList.toggle('sq-plain-racer-themes'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.equal(await notes.evaluate(el=>el.scrollTop),top);
    await key(emblem('none'));
    assert(await save.isDisabled());
    assert.match(await notes.textContent(),/Podium crown/);
    await key(tab('accessory'));
    await key(roof('none'));
    assert(await save.isEnabled());
    await page.setViewportSize({width:1366,height:768});
    await save.click();
    assert.equal(await panel.locator('[data-save-state]').textContent(),'Saved on this device');
    await open();
    await launch.click();
    await tab('finish').click();
    await panel.locator('[data-option-category="finish"][data-workshop-option="satin"][aria-pressed="true"]').waitFor();
    assert.equal(await roof('crown').getAttribute('aria-pressed'),'false');
  }finally{
    await browser?.close();
    await server.close();
  }
});
