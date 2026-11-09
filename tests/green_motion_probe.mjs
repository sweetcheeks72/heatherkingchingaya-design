// Actual-site regression for the owner-approved 8 November green/motion layout.
// Run serially with browser_probe.mjs; uses the same installed Playwright/Chrome.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const root=path.resolve(import.meta.dirname,'..'),out=path.join(root,'verification/latest');
const url=process.env.SITE_URL||'http://127.0.0.1:4184/';
const result={status:'RUNNING',url,startedAt:new Date().toISOString(),checks:[],errors:[]};
const browser=await chromium.launch({chromiumSandbox:true,...(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{})});
const deadline=setTimeout(()=>{result.errors.push('120-second deadline exceeded');browser.close();},120000);
const record=(name,condition,detail)=>{assert.ok(condition,name);result.checks.push({name,detail});};
async function pageAt(width,reducedMotion='reduce'){
 const p=await browser.newPage({viewport:{width,height:900},reducedMotion});
 p.on('pageerror',e=>result.errors.push(e.message));p.on('console',m=>{if(m.type()==='error')result.errors.push(m.text())});
 p.on('requestfailed',r=>result.errors.push(r.url()+': '+r.failure()?.errorText));
 await p.goto(url);await p.evaluate(()=>document.fonts.ready);return p;
}
async function noAdvance(p,start,duration=4700){
 // Real elapsed interval beyond one rotation, without mocked clocks or timers.
 let advanced=false;try{await p.waitForFunction(x=>Math.abs(document.querySelector('#kc-gallery-track').scrollLeft-x)>3,start,{timeout:duration});advanced=true}catch(e){if(e.name!=='TimeoutError')throw e}
 record('Gallery remains stationary for a full rotation interval',!advanced,{start,duration});
}
try{
 await mkdir(out,{recursive:true});
 for(const width of [1440,768,390,320]){
  const p=await pageAt(width);await p.evaluate(()=>Promise.all([...document.images].filter(i=>i.src).map(i=>{i.loading='eager';return i.decode()})));
  record(`${width}: Lato body text`,await p.locator('body').evaluate(e=>getComputedStyle(e).fontFamily.startsWith('Lato')&&document.fonts.check('400 16px Lato')));
  record(`${width}: three About paragraphs`,await p.locator('#about .body-copy p').count()===3);
  record(`${width}: six services`,JSON.stringify(await p.locator('#services .row-title').allTextContents())===JSON.stringify(['Room Refresh','Renovation Design','New Build Design','Commercial Interiors','Decor & Styling','Hourly Consultation']));
  record(`${width}: removed top location and hero captions`,await p.locator('.site-header .header-location,.kc-photo-hero figcaption').count()===0);
  record(`${width}: obsolete model labels removed`,!/architecture in miniature|architectural model/i.test(await p.locator('main').innerText()));
  const hero=await p.locator('.hero-image-stage').boundingBox();record(`${width}: shorter 2:1 hero`,Math.abs(hero.width/hero.height-2)<.01,hero);
  record(`${width}: reduced motion disables water and carousel`,await p.locator('#kc-water-toggle').isDisabled()&&await p.locator('#kc-gallery-toggle').isDisabled());
  const frames=await p.locator('.kc-gallery-track .study-image').evaluateAll(es=>es.map(e=>({w:e.offsetWidth,h:e.offsetHeight,fit:getComputedStyle(e.querySelector('img')).objectFit})));
  record(`${width}: all twelve previews have equal frames and fill them`,frames.length===12&&frames.every(e=>Math.abs(e.w-frames[0].w)<1&&Math.abs(e.h-frames[0].h)<1&&e.fit==='cover'),frames);
  const frame=p.locator('#process .kc-editorial-image');
  const measure=()=>frame.evaluate(e=>{const i=e.querySelector('img'),s=getComputedStyle(i);return{w:e.offsetWidth,h:e.offsetHeight,iw:i.offsetWidth,ih:i.offsetHeight,fit:s.objectFit,position:s.objectPosition}});
  const before=await measure();for(const summary of await p.locator('#process summary').all())await summary.click();
  record(`${width}: process image frame and crop stay fixed`,JSON.stringify(before)===JSON.stringify(await measure()),before);
  for(const summary of await p.locator('#services summary').all())await summary.click();
  record(`${width}: requested service prices visible`,await p.getByText('Starting at $350',{exact:true}).isVisible()&&await p.getByText('$95 / hour',{exact:true}).isVisible());
  record(`${width}: compact green footer`,await p.locator('footer').evaluate(e=>e.offsetHeight<430&&getComputedStyle(e).backgroundColor==='rgb(80, 88, 63)'&&!e.innerText.includes('Thoughtful spaces')));
  record(`${width}: expanded sections do not overflow`,await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width===1440){
   // Mutation control: restore the former stretch behavior on this disposable page only.
   const fault=await p.addStyleTag({content:'.process.kc-editorial{align-items:stretch!important}.process .kc-editorial-image{height:auto!important;align-self:stretch!important}'});
   const wrong=await measure();record('Fixed-image assertion detects former stretch behavior',JSON.stringify(before)!==JSON.stringify(wrong),{before,wrong});await fault.evaluate(e=>e.remove());
   record('Fixed-image frame restored after negative control',JSON.stringify(before)===JSON.stringify(await measure()));
  }
  await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await p.screenshot({path:path.join(out,`green-heading-${width}.png`)});
  // Document-coordinate screenshots exclude displaced fixed elements in tall element captures.
  for(const id of ['about','process','services','site-footer']){const box=await p.locator('#'+id).boundingBox();await p.screenshot({path:path.join(out,`green-${id}-${width}.png`),fullPage:true,clip:{x:box.x,y:box.y,width:box.width,height:box.height}})}
  await p.close();
 }
 const p=await pageAt(1440,'no-preference');
 await p.waitForFunction(()=>document.querySelector('.kc-water-ripples-a').getAnimations().some(a=>a.playState==='running'&&a.currentTime>0));
 const poolTime=await p.locator('.kc-water-ripples-a').evaluate(e=>e.getAnimations()[0].currentTime);
 const poolBox=await p.locator('.kc-hero-art').boundingBox();const poolClip={x:poolBox.x+1167*poolBox.width/1800,y:poolBox.y+805*poolBox.width/1800,width:144*poolBox.width/1800,height:153*poolBox.width/1800};
 const poolA=await p.screenshot({clip:poolClip});await p.waitForFunction(t=>document.querySelector('.kc-water-ripples-a').getAnimations()[0].currentTime>t+500,poolTime);const poolB=await p.screenshot({clip:poolClip});
 record('Pool ripples change rendered pixels',!poolA.equals(poolB));
 await p.getByRole('button',{name:'Pause water',exact:true}).click();record('Water control pauses both ripple layers',await p.locator('.kc-water-ripples').evaluateAll(es=>es.every(e=>getComputedStyle(e).animationPlayState==='paused')));
 await p.getByRole('button',{name:'Play water',exact:true}).click();record('Water control resumes',await p.locator('.kc-water-ripples-a').evaluate(e=>getComputedStyle(e).animationPlayState==='running'));
 await p.locator('#projects').scrollIntoViewIfNeeded();await p.mouse.move(1,1);
 await p.waitForFunction(()=>document.querySelector('#kc-gallery-track').scrollLeft>100,null,{timeout:7000});
 record('Gallery advances automatically on the real clock',true);
 await p.locator('#kc-gallery-toggle').click();await p.waitForFunction(()=>{const t=document.querySelector('#kc-gallery-track');return t.scrollLeft===Math.round(t.firstElementChild.getBoundingClientRect().width+parseFloat(getComputedStyle(t).gap))});
 await noAdvance(p,await p.locator('#kc-gallery-track').evaluate(e=>e.scrollLeft));
 await p.locator('#kc-gallery-toggle').click();await p.mouse.move(1,1);const start=await p.locator('#kc-gallery-track').evaluate(e=>e.scrollLeft);
 await p.waitForFunction(x=>document.querySelector('#kc-gallery-track').scrollLeft>x+100,start,{timeout:7000});record('Explicit play resumes automatic advance',true);
 await p.locator('#kc-gallery-next').focus();record('Keyboard focus pauses automatic rotation',await p.locator('#kc-gallery-toggle').innerText()==='Play slideshow');
 // Resume while pointer remains over the gallery: hover must suppress the scheduled advance.
 await p.locator('#kc-gallery-toggle').click();await p.locator('#work-title').hover();await p.waitForFunction(()=>{const t=document.querySelector('#kc-gallery-track'),s=t.firstElementChild.getBoundingClientRect().width+parseFloat(getComputedStyle(t).gap);return Math.abs(t.scrollLeft-Math.round(2*s))<.1});
 await noAdvance(p,await p.locator('#kc-gallery-track').evaluate(e=>e.scrollLeft));
 await p.mouse.move(1,1);await p.locator('#kc-gallery-track').evaluate(e=>e.scrollTo({left:e.scrollWidth,behavior:'instant'}));
 await p.waitForFunction(()=>document.querySelector('#kc-gallery-track').scrollLeft===0,null,{timeout:7000});record('Automatic gallery wraps from the end to the beginning',true);
 await p.locator('.study-1 [data-lightbox]').click();record('Viewer retains uncropped model overlay',await p.locator('.viewer-scene').getAttribute('preserveAspectRatio')==='xMidYMid meet');await p.keyboard.press('Escape');
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>document.querySelector('#kc-gallery-toggle').disabled&&document.querySelector('#kc-water-toggle').disabled);record('Live reduced-motion change stops automatic controls',await p.locator('#kc-gallery-toggle').isDisabled()&&await p.locator('#kc-water-toggle').isDisabled());
 await p.close();assert.deepEqual(result.errors,[]);result.status='PASS';console.log(`PASS: ${result.checks.length} green/motion checks`);
}catch(e){result.status='FAIL';result.errors.push(e.stack);process.exitCode=1;console.error(e)}finally{clearTimeout(deadline);await browser.close();result.finishedAt=new Date().toISOString();await writeFile(path.join(out,'green-motion-report.json'),JSON.stringify(result,null,2))}
