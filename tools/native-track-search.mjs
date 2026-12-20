const {completeTrackShortcutTutorial}=await import(new URL('./track-shortcut-progress.mjs'+new URL(import.meta.url).search,import.meta.url).href);
const searchModuleUrl=new URL('./search-text.mjs',import.meta.url);
searchModuleUrl.search=new URL(import.meta.url).search;
const {normalizeSearchText,searchMatches,searchAliases}=await import(searchModuleUrl.href);

export function enhanceNativeTrackSearch({document,metadata=[]}={}){
  const byName=new Map(metadata.map(row=>[normalizeSearchText(row.name),row]));
  const images=metadata.filter(row=>typeof row.thumbnail==='string');
  const selector='.track-selection-ui .search-bar-container input';
  const preference='polytrack-keep-community-search-v1';
  const preferenceEvent='sq-community-search-preference-change';
  const versionShortcutLabel='Previous: Shift + Left Arrow or Shift + A. Next: Shift + Right Arrow or Shift + D.';
  const versionDirection=key=>{
    switch(key?.toLowerCase()){
      case 'arrowleft': case 'a': return -1;
      case 'arrowright': case 'd': return 1;
      default: return 0;
    }
  };
  const controls=new Map(),watchedMenus=new WeakSet();
  let returnState=null,keepReturn=true;
  try{keepReturn=document.defaultView.localStorage.getItem(preference)!=='off';}catch{}
  const labelled=new WeakSet(),nativeMatches=new WeakMap(),watchedPanes=new WeakSet();let tutorialCleanup=null,previousPane=null,previousTab=null,frame=0,paneObserver=null;
  const describe=tile=>{
    const name=tile.querySelector('.track-title p')?.textContent||tile.querySelector('.track-title')?.textContent||'';
    const thumbnail=tile.querySelector('img.thumbnail');
    const image=thumbnail?.getAttribute('src')||'';
    const row=images.find(item=>image.endsWith(item.thumbnail))||byName.get(normalizeSearchText(name));
    const aliases=tile.classList.contains('sq-permanent-track')?['Rolling Hills Racer','Rolling Hills Raceway','RHR',...searchAliases(name)]:searchAliases(name);
    const primary=row?.plainName||aliases.find(value=>/^[\x20-\x7e]+$/.test(value))||name.normalize('NFKC');
    const label=[primary,row?.author?'by '+row.author:''].filter(Boolean).join('. ');
    tile.setAttribute('aria-label',label);
    tile.querySelector('button')?.setAttribute('aria-label',label);
    if(thumbnail)thumbnail.alt=primary+' track preview';
    labelled.add(tile);
    return {name,row,aliases};
  };
  const decorate=()=>{
    for(const tile of document.querySelectorAll('.track-selection-ui .track'))if(!labelled.has(tile))describe(tile);
    for(const pane of document.querySelectorAll('.track-selection-ui .tracks-container'))if(paneObserver&&!watchedPanes.has(pane)){
      paneObserver.observe(pane,{attributes:true,attributeFilter:['class']});watchedPanes.add(pane);
    }
    for(const menu of document.querySelectorAll('.track-selection-ui,.track-info-ui'))if(paneObserver&&!watchedMenus.has(menu)){
      paneObserver.observe(menu,{attributes:true,attributeFilter:['class','hidden','style']});watchedMenus.add(menu);
    }
    for(const nav of document.querySelectorAll('.track-selection-ui .community-track-versions')){
      nav.setAttribute('aria-keyshortcuts','Shift+ArrowLeft Shift+A Shift+ArrowRight Shift+D');
      nav.title=versionShortcutLabel;
    }
    for(const input of document.querySelectorAll(selector)){
      input.setAttribute('aria-label','Search tracks or authors');
      input.title='Community: Enter opens an exact match. X outside the field or Escape clears this search. 1-9 open visible tracks; ? picks from this list; ! picks from all loaded tracks.';
    }
  };
  const capture=event=>{
    if(!event.target.matches?.(selector))return;
    const menu=event.target.closest('.track-selection-ui');
    previousPane=menu.querySelector('.tracks-container.open');
    previousTab=menu.querySelector('.image-button-container>button.selected');
  };
  const apply=(input,{nativeFiltered=false,restorePane=false}={})=>{
    const menu=input.closest('.track-selection-ui'),query=input.value;if(!menu)return;
    const groups=new Set(),officialPane=menu.querySelector('.tracks-container'),matchesByTile=new Map();
    for(const tile of menu.querySelectorAll('.track')){
      const {name,row,aliases}=describe(tile);
      if(nativeFiltered)nativeMatches.set(tile,{query,match:tile.style.display!=='none'});
      const evidence=nativeMatches.get(tile);
      matchesByTile.set(tile,!query.trim()||evidence?.query===query&&evidence.match||searchMatches(query,name,row?.plainName,row?.name,row?.author,...aliases));
    }
    const relaxOfficial=!!query.trim()&&officialPane&&![...matchesByTile].some(([tile,match])=>officialPane.contains(tile)&&match);
    for(const [tile,match]of matchesByTile){
      tile.style.display=match||relaxOfficial&&officialPane.contains(tile)?'':'none';groups.add(tile.parentElement);
    }
    for(const group of groups){
      if(group?.classList.contains('tracks-container'))continue;
      group.style.display=[...group.querySelectorAll('.track')].some(tile=>tile.style.display!=='none')?'':'none';
    }
    if(restorePane&&previousPane?.isConnected&&previousTab?.isConnected&&!previousPane.classList.contains('open'))previousTab.click();
    syncRandom();
  };
  const bubble=event=>{if(event.target.matches?.(selector))apply(event.target,{nativeFiltered:true,restorePane:true});};
  const tabClick=event=>{
    const button=event.target.closest?.('.track-selection-ui .image-button-container>button');
    if(button){const input=button.closest('.track-selection-ui').querySelector('.search-bar-container input');if(input)apply(input);}
  };
  const visible=node=>Boolean(node?.getClientRects().length&&!node.closest('[hidden],[inert],.hidden'));
  const blocked=()=>[...document.querySelectorAll('#overallLeaderboardPanel, .sq-events-overlay, .sq-extra-overlay, .track-info-ui, .settings-menu-ui, .editor-ui, .pause-screen-ui, .speedometer-ui, dialog[open], [role="dialog"], [role="alertdialog"]')]
    .some(node=>node.getClientRects().length&&!node.closest('[hidden],[inert],.hidden'));
  const activeCommunity=()=>[...document.querySelectorAll('.track-selection-ui .tracks-container.open')]
    .find(pane=>pane.querySelector('.community-track-versions')&&pane.getClientRects().length&&!pane.closest('[hidden],[inert],.hidden'));
  const readVersion=pane=>pane?.querySelector('.community-track-versions .selected')?.textContent.trim()||'';
  const scrollHosts=pane=>[pane,pane.querySelector('.wrapper')].filter(Boolean);
  const typeQuery=(input,value)=>{
    input.value=value;
    input.dispatchEvent(new document.defaultView.Event('input',{bubbles:true}));
  };
  const rememberReturn=event=>{
    if(!keepReturn||event.defaultPrevented||blocked())return;
    const button=event.target.closest?.('.track-selection-ui .track > button:not(:disabled)');
    const pane=activeCommunity();
    if(!button||!pane?.contains(button)||button.closest('.sq-featured-events'))return;
    const menu=pane.closest('.track-selection-ui');
    const tabs=[...menu.querySelectorAll('.image-button-container:not(.community-track-versions)>button')];
    returnState={menu,button,track:button.getAttribute('aria-label'),tab:tabs.findIndex(button=>button.classList.contains('selected')),
      query:menu.querySelector('.search-bar-container input')?.value||'',version:readVersion(pane),
      scroll:scrollHosts(pane).map(node=>node.scrollTop),departed:false};
  };
  function restoreReturn(){
    if(!returnState)return;
    const state=returnState;
    const menu=[...document.querySelectorAll('.track-selection-ui')].find(visible);
    if(!menu||blocked()){state.departed=true;return;}
    if(!state.departed)return;
    returnState=null;
    let pane=activeCommunity();
    if(!pane&&state.tab>=0){
      const tabs=menu.querySelectorAll('.image-button-container:not(.community-track-versions)>button');
      tabs[state.tab]?.click();
      pane=activeCommunity();
    }
    if(!pane)return;
    const button=[...pane.querySelectorAll('.community-track-versions button:not(:disabled)')]
      .find(button=>visible(button)&&button.textContent.trim()===state.version);
    if(button&&!button.classList.contains('selected'))button.click();
    const input=menu.querySelector('.search-bar-container input');
    if(input&&input.value!==state.query)typeQuery(input,state.query);
    view.requestAnimationFrame(()=>{
      const current=activeCommunity();
      if(current&&current.closest('.track-selection-ui')===menu&&!blocked()){
        scrollHosts(current).forEach((node,i)=>{node.scrollTop=state.scroll[i]||0;});
        if(document.activeElement===document.body&&readVersion(current)===state.version){
          const same=current.contains(state.button)&&visible(state.button);
          const matches=same?[state.button]:[...choices(current)].filter(b=>state.track&&b.getAttribute('aria-label')===state.track);
          if(matches.length===1)matches[0].focus({preventScroll:true});
        }
      }
    });
  }
  function syncReturnSetting(){
    for(const [pane,label] of controls)if(!pane.isConnected){label.remove();controls.delete(pane);}
    const pane=activeCommunity(),list=pane?.querySelector(':scope > .wrapper');
    if(!list)return;
    if(controls.has(pane)){
      const label=controls.get(pane);
      if(list.nextElementSibling!==label)list.after(label);
      return;
    }
    const label=document.createElement('label'),toggle=document.createElement('input');
    label.className='sq-community-remember-search';toggle.type='checkbox';toggle.checked=keepReturn;
    toggle.addEventListener('change',()=>{
      try{view.localStorage.setItem(preference,toggle.checked?'on':'off');}catch{}
      document.dispatchEvent(new view.Event(preferenceEvent));
    });
    label.append(toggle,' Remember search when returning');
    list.after(label);controls.set(pane,label);
  }
  const refreshPreference=()=>{
    try{keepReturn=view.localStorage.getItem(preference)!=='off';}catch{}
    if(!keepReturn)returnState=null;
    for(const label of controls.values())label.querySelector('input').checked=keepReturn;
  };
  const onStorage=event=>{if(event.key===preference||event.key===null)refreshPreference();};
  function* choices(pane,all=false){
    const menu=pane.closest('.track-selection-ui'),query=all?'':menu.querySelector('.search-bar-container input')?.value.trim();
    for(const tile of (all?menu:pane).querySelectorAll('.track')){
      if(tile.closest('[hidden],[inert],.sq-kodub-weekly')||!all&&!tile.getClientRects().length)continue;
      // The event strip remains visible even when a search excludes its permanent track.
      if(query&&tile.classList.contains('sq-permanent-track')){
        const {name,row,aliases}=describe(tile);
        if(!searchMatches(query,name,row?.plainName,row?.name,row?.author,...aliases))continue;
      }
      const button=tile.querySelector(':scope > button:not(:disabled)');
      if(button&&(all||button.getClientRects().length))yield button;
    }
  }
  const pickTrack=(pane,slot=null,all=false)=>{
    const list=[...choices(pane,all)];
    return list[slot??Math.floor(Math.random()*list.length)];
  };
  let randomButton=null;
  function syncRandom(){
    const pane=activeCommunity(),field=pane?.closest('.track-selection-ui')?.querySelector('.bar > .search-bar-container');
    if(!field){randomButton?.remove();return;}
    if(!randomButton){
      randomButton=document.createElement('button');
      randomButton.type='button';randomButton.className='button';
      randomButton.textContent='Random Track';randomButton.title='Pick from this list (?)';
      randomButton.setAttribute('aria-keyshortcuts','?');
      randomButton.addEventListener('click',()=>{
        const current=activeCommunity();
        if(current&&!blocked()&&current.closest('.track-selection-ui').contains(randomButton))pickTrack(current)?.click();
      });
    }
    if(field.nextElementSibling!==randomButton)field.after(randomButton);
    randomButton.disabled=choices(pane).next().done;
  }
  const watchTutorial=name=>{
    tutorialCleanup?.();
    const expected=normalizeSearchText(name),view=document.defaultView;
    if(!expected||!view?.MutationObserver)return;
    const finish=()=>{
      observer.disconnect();
      view.clearTimeout(timer);
      tutorialCleanup=null;
    };
    const observer=new view.MutationObserver(()=>{
      const opened=[...document.querySelectorAll('.track-info-ui:not(.hidden)')].find(node=>
        node.getClientRects().length&&normalizeSearchText(node.textContent).includes(expected));
      if(!opened)return;
      try{completeTrackShortcutTutorial(view.localStorage);}catch{}
      finish();
    });
    const timer=view.setTimeout(finish,5000);
    tutorialCleanup=finish;
    observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','hidden']});
  };
  const communitySearchKeys=event=>{
    if(event.defaultPrevented||event.repeat||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.shiftKey&&versionDirection(event.key))return;
    const target=event.target;
    const inSearch=target?.matches?.(selector);
    if(!inSearch&&(target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"]')||target?.isContentEditable))return;
    if(blocked())return;
    const pane=activeCommunity(),input=pane?.closest('.track-selection-ui')?.querySelector('.search-bar-container input');
    if(!input?.getClientRects().length||input.disabled||(inSearch&&target!==input))return;
    // On US keyboards Shift+1 is also '!'. Leave tab chords to the native menu handler.
    if(event.shiftKey&&/^Digit[1-3]$/.test(event.code)&&
       pane.closest('.track-selection-ui')?.querySelectorAll(':scope > .image-button-container > button').length>=3)return;
    if(inSearch&&['Backspace','Delete'].includes(event.key)){event.stopPropagation();return;}
    const owned=target?.closest?.('[aria-keyshortcuts]')?.getAttribute('aria-keyshortcuts')?.toLowerCase().split(/\s+/).includes(event.key.toLowerCase());
    const clear=!owned&&!event.shiftKey&&(event.key==='Escape'||(!inSearch&&event.key.toLowerCase()==='x'));
    if(clear&&input.value){
      event.preventDefault();event.stopPropagation();typeQuery(input,'');return;
    }
    if(!inSearch&&!owned&&event.key.toLowerCase()==='x')return;
    const enter=event.key==='Enter'&&!event.shiftKey;
    const slot=!event.shiftKey&&/^[1-9]$/.test(event.key)?Number(event.key)-1:null;
    const randomHere=event.key==='?',randomAll=event.key==='!';
    if(inSearch?!enter:slot===null&&!randomHere&&!randomAll&&!/^\p{L}$/u.test(event.key)&&event.key!=='/')return;
    if(!inSearch&&(slot!==null||randomHere||randomAll)){
      const button=pickTrack(pane,slot,randomAll);
      if(!button)return;
      event.preventDefault();event.stopPropagation();
      button.click();
      return;
    }
    if(enter){
      const query=normalizeSearchText(input.value);
      if(!query)return;
      const matches=[];
      for(const tile of pane.querySelectorAll('.track')){
        if(!tile.getClientRects().length||tile.closest('[hidden],[inert]'))continue;
        const {name,row,aliases}=describe(tile);
        if(![name,row?.name,row?.plainName,...aliases].some(value=>normalizeSearchText(value)===query))continue;
        const button=tile.querySelector('button:not(:disabled)');
        if(button?.getClientRects().length)matches.push({button,name});
      }
      if(matches.length!==1)return;
      event.preventDefault();event.stopPropagation();
      watchTutorial(matches[0].name);
      matches[0].button.click();
      return;
    }
    event.preventDefault();event.stopPropagation();
    input.focus({preventScroll:true});
    if(event.key==='/'){input.select();return;}
    typeQuery(input,event.key);
  };
  const communityVersionKeys=event=>{
    const direction=versionDirection(event.key);
    if(!direction||event.defaultPrevented||event.repeat||event.isComposing||!event.shiftKey||event.altKey||event.ctrlKey||event.metaKey)return;
    const target=event.target;
    if(target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"],[role="listbox"],[role="slider"],[role="spinbutton"]')||
      target?.isContentEditable||view.getSelection()?.isCollapsed===false||blocked())return;
    const nav=activeCommunity()?.querySelector('.community-track-versions');
    if(!nav)return;
    const key='shift+'+event.key.toLowerCase();
    for(let owner=target;owner?.getAttribute;owner=owner.parentElement){
      if(owner!==nav&&owner.getAttribute('aria-keyshortcuts')?.toLowerCase().split(/\s+/).includes(key))return;
    }
    const buttons=[...nav.querySelectorAll('button:not(:disabled)')].filter(button=>button.getClientRects().length);
    const current=buttons.findIndex(button=>button.classList.contains('selected'));
    if(current<0||buttons.length<2)return;
    const next=buttons[(current+direction+buttons.length)%buttons.length];
    event.preventDefault();event.stopPropagation();
    const moveFocus=nav.contains(document.activeElement);
    next.click();
    if(moveFocus&&next.isConnected)next.focus({preventScroll:true});
  };
  const view=document.defaultView;
  const refresh=()=>{
    if(frame)return;
    frame=view.requestAnimationFrame(()=>{frame=0;decorate();restoreReturn();syncReturnSetting();for(const input of document.querySelectorAll(selector))apply(input);});
  };
  paneObserver=view?.MutationObserver?new view.MutationObserver(refresh):null;
  const observer=view?.MutationObserver?new view.MutationObserver(records=>{
    if(!records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&(node.matches?.('.track-selection-ui,.track,.track-info-ui')||node.querySelector?.('.track-selection-ui,.track,.track-info-ui')))))return;
    refresh();
  }):null;
  observer?.observe(document.body,{childList:true,subtree:true});
  decorate();syncRandom();syncReturnSetting();document.addEventListener('input',capture,true);document.addEventListener('input',bubble);document.addEventListener('click',tabClick);
  document.addEventListener('click',rememberReturn,true);
  document.addEventListener(preferenceEvent,refreshPreference);
  view.addEventListener('storage',onStorage);
  document.addEventListener('keydown',communitySearchKeys,true);
  document.addEventListener('keydown',communityVersionKeys,true);
  return {apply,dispose(){randomButton?.remove();tutorialCleanup?.();document.removeEventListener('keydown',communitySearchKeys,true);document.removeEventListener('keydown',communityVersionKeys,true);document.removeEventListener(preferenceEvent,refreshPreference);view.removeEventListener('storage',onStorage);observer?.disconnect();paneObserver?.disconnect();if(frame)view.cancelAnimationFrame(frame);document.removeEventListener('input',capture,true);document.removeEventListener('input',bubble);document.removeEventListener('click',tabClick);document.removeEventListener('click',rememberReturn,true);for(const label of controls.values())label.remove();controls.clear();}};
}
