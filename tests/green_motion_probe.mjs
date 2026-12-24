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
// Each effect runs only while it is on screen, so each is brought there first.
async function moves(p){return p.evaluate(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms)),track=document.querySelector('#kc-gallery-track'),water=document.querySelector('#kc-water-wind feDisplacementMap');
 track.scrollIntoView({block:'center',behavior:'instant'});await wait(150);let a=track.scrollLeft;await wait(300);let moved=track.scrollLeft!==a;
 document.querySelector('.kc-breeze').scrollIntoView({block:'center',behavior:'instant'});await wait(150);a=water.getAttribute('scale');await wait(300);moved=moved||water.getAttribute('scale')!==a;scrollTo({top:0,behavior:'instant'});return moved})}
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
  record(`${width}: bundled Radlush headings`,await p.locator('#services h2').evaluate(e=>getComputedStyle(e).fontFamily.includes('Radlush')&&document.fonts.check('700 32px Radlush')));
  record(`${width}: two About paragraphs`,await p.locator('#about .body-copy p').count()===2);
  record(`${width}: six services`,JSON.stringify(await p.locator('#services .row-title').allTextContents())===JSON.stringify(['Room Refresh','Renovations','New Builds','Commercial Interiors','Decor + Styling','Hourly Consultation']));
  record(`${width}: removed top location and hero captions`,await p.locator('.site-header .header-location,.kc-photo-hero figcaption').count()===0);
  record(`${width}: obsolete model labels removed`,!/architecture in miniature|architectural model/i.test(await p.locator('main').innerText()));
  const hero=await p.locator('.kc-cafe-stage').boundingBox();record(`${width}: café heading keeps its approved crop`,Math.abs(hero.width/hero.height-(width>650?1.82:1.13))<.01,hero);
  record(`${width}: reduced motion disables water and carousel`,!await moves(p));
  const frames=await p.locator('.kc-gallery-track > :not([data-clone]) .study-image').evaluateAll(es=>es.map(e=>({w:e.offsetWidth,h:e.offsetHeight,fit:getComputedStyle(e.querySelector('img')).objectFit})));
  record(`${width}: all ten previews have equal frames and fill them`,frames.length===10&&frames.every(e=>Math.abs(e.w-frames[0].w)<1&&Math.abs(e.h-frames[0].h)<1&&e.fit==='cover'),frames);
  const frame=p.locator('#services .kc-hero-art');
  const measure=()=>frame.evaluate(e=>{const i=e.querySelector('img'),s=getComputedStyle(i);return{w:e.offsetWidth,h:e.offsetHeight,iw:i.offsetWidth,ih:i.offsetHeight,fit:s.objectFit,position:s.objectPosition}});
  const before=await measure();for(const summary of await p.locator('#services summary').all())await summary.click();
  record(`${width}: Services image frame and crop stay fixed`,JSON.stringify(before)===JSON.stringify(await measure()),before);
  for(const summary of await p.locator('#process summary').all())await summary.click();
  record(`${width}: requested service prices visible`,await p.getByText('Starting at $350',{exact:true}).isVisible()&&await p.getByText('$95 / hour',{exact:true}).isVisible());
  record(`${width}: compact graphite footer`,await p.locator('footer').evaluate(e=>e.offsetHeight<430&&getComputedStyle(e).backgroundColor==='rgb(60, 55, 68)'&&!e.innerText.includes('Thoughtful spaces')));
  record(`${width}: expanded sections do not overflow`,await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width===1440){
   // Mutation control: restore the former stretch behavior on this disposable page only.
   const fault=await p.addStyleTag({content:'.services .hero-image-stage,.services .kc-hero-art{aspect-ratio:auto!important;height:100%!important}'});
   const wrong=await measure();record('Fixed-image assertion detects former stretch behavior',JSON.stringify(before)!==JSON.stringify(wrong),{before,wrong});await fault.evaluate(e=>e.remove());
   record('Fixed-image frame restored after negative control',JSON.stringify(before)===JSON.stringify(await measure()));
  }
  await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await p.screenshot({path:path.join(out,`green-heading-${width}.png`)});
  // Document-coordinate screenshots exclude displaced fixed elements in tall element captures.
  for(const id of ['about','process','services','site-footer']){const box=await p.locator('#'+id).boundingBox();await p.screenshot({path:path.join(out,`green-${id}-${width}.png`),fullPage:true,clip:{x:box.x,y:box.y,width:box.width,height:box.height}})}
  await p.close();
 }
 const p=await pageAt(1440,'no-preference');
 record('The same measurement sees motion when it is allowed',await moves(p));
 const leaf=p.locator('#kc-leaf-wind feDisplacementMap'),water=p.locator('#kc-water-wind feDisplacementMap');
 // The breeze and water run only while the model, now in Working Together, is on screen.
 const showModel=()=>p.locator('.kc-hero-art').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await showModel();
 const initial=await leaf.getAttribute('scale');
 await p.waitForFunction(s=>Math.abs(+document.querySelector('#kc-leaf-wind feDisplacementMap').getAttribute('scale')-s)>.3,+initial);
 record('Tree breeze changes on the real clock',true);
 const waterPath=await p.locator('#kc-real-water-edge path').getAttribute('d');
 const coverage=()=>p.locator('#kc-real-water-edge path').evaluate(e=>[new DOMPoint(900,780),new DOMPoint(1110,875),new DOMPoint(1240,880)].every(point=>e.isPointInFill(point)));
 record('L-shaped water covers the house arm, bend and square end',await coverage());
 await p.locator('#kc-real-water-edge path').evaluate(e=>e.setAttribute('d','M1209 805 L1311 848 L1258 958 L1167 914 Z'));
 record('Pool regression rejects the former square-only fill',!(await coverage()));
 await p.locator('#kc-real-water-edge path').evaluate((e,d)=>e.setAttribute('d',d),waterPath);
 record('Complete pool coverage restored',await coverage());
 const contained=()=>p.locator('#kc-real-water-edge path').evaluate(e=>[new DOMPoint(900,802),new DOMPoint(1315,850),new DOMPoint(1200,790)].every(point=>!e.isPointInFill(point)));
 record('Water excludes the front wall, outer rim and ground',await contained());
 await p.locator('#kc-real-water-edge path').evaluate(e=>e.setAttribute('d','M822 759 L856 750 L1155 879 L1209 805 L1311 848 L1258 958 L822 775 Z'));
 record('Containment rejects the former wall spill',!(await contained()));
 await p.locator('#kc-real-water-edge path').evaluate((e,d)=>e.setAttribute('d',d),waterPath);
 record('Pool containment restored',await contained());

 const measure=()=>p.locator('#kc-gallery-track').evaluate(e=>e.scrollLeft);
 await p.locator('#projects').scrollIntoViewIfNeeded();await p.mouse.move(1,1);
 const start=await measure();await p.waitForFunction(x=>document.querySelector('#kc-gallery-track').scrollLeft>x+12,start,{timeout:3000});
 record('Gallery glides automatically on the real clock',true);
 record('No motion button',await p.getByRole('button',{name:/motion/i}).count()===0);
 await p.locator('#kc-gallery-track').hover();const under=await measure();await p.waitForFunction(x=>document.querySelector('#kc-gallery-track').scrollLeft>x+30,under,{timeout:3000});
 record('Gallery keeps circling under the mouse',true);
 const photo=await p.locator('[data-lightbox]').nth(1).boundingBox();await p.mouse.click(photo.x+photo.width/2,photo.y+photo.height/2,{delay:120});
 record('A moving photo opens with a click',await p.locator('#study-viewer').isVisible());await noAdvance(p,await measure(),800);record('Gallery is still while a photo is open',true);
 await p.keyboard.press('Escape');const closed=await measure();await p.waitForFunction(x=>document.querySelector('#kc-gallery-track').scrollLeft>x+30,closed,{timeout:3000});
 record('Gallery circles again after a photo is closed, also with Escape',true);
 const drift=await measure();for(let i=0;i<60;i++){await p.mouse.wheel(-1,0);await p.waitForTimeout(16)}
 record('Gentle sideways scrolling is followed',Math.abs(await measure()-drift+60)<20,{drift,now:await measure()});
 const again=await p.locator('[data-lightbox]').nth(1).evaluate(e=>{const v=[...document.querySelectorAll('.kc-gallery-track .study-image')].map(a=>a.getBoundingClientRect()).find(r=>r.left>100&&r.right<innerWidth);return{x:v.left+v.width/2,y:v.top+v.height/2}});
 await p.mouse.click(again.x,again.y);await p.locator('.viewer-close').focus();await p.keyboard.press('Tab');await p.locator('.viewer-close').focus();await p.keyboard.press('Enter');await p.waitForFunction(()=>!document.querySelector('#study-viewer').open);
 await noAdvance(p,await measure(),800);record('A photo closed with the keyboard stays in view',await p.evaluate(()=>{const r=document.activeElement.getBoundingClientRect();return document.activeElement.matches('[data-lightbox]')&&r.right>0&&r.left<innerWidth}));
 await p.evaluate(()=>document.activeElement.blur());await p.mouse.move(1,1);
 await p.locator('#kc-gallery-track').evaluate(t=>t.scrollLeft=t.children[10].offsetLeft-t.firstElementChild.offsetLeft-5);
 await p.waitForFunction(()=>document.querySelector('#kc-gallery-track').scrollLeft<20,null,{timeout:3000});
 record('Gallery wraps continuously at the duplicate seam',true);
 record('Loop copies are fully visible',await p.locator('[data-clone]').evaluateAll(es=>es.every(e=>getComputedStyle(e).opacity==='1')));
 const visibleCopies=()=>p.locator('[data-clone]').evaluateAll(es=>es.every(e=>getComputedStyle(e).opacity==='1'));
 const fault=await p.addStyleTag({content:'.kc-film .kc-gallery-track>[data-clone]{transition:none!important;opacity:0!important}'});
 record('Loop visibility assertion rejects blank repeated frames',!(await visibleCopies()));await fault.evaluate(e=>e.remove());await p.waitForFunction(()=>[...document.querySelectorAll('[data-clone]')].every(e=>getComputedStyle(e).opacity==='1'));record('Loop frames recover after fault removal',await visibleCopies());
 await p.keyboard.press('Tab');await p.locator('[data-lightbox]').first().focus();await noAdvance(p,await measure(),800);
 record('Keyboard focus holds gallery still',true);
 await p.keyboard.press('Enter');record('Keyboard opens image viewer',await p.locator('#study-viewer').isVisible());await p.keyboard.press('Escape');
 await p.emulateMedia({reducedMotion:'reduce'});await p.locator('body').evaluate(()=>document.activeElement.blur());await p.mouse.move(1,1);await noAdvance(p,await measure(),800);record('Live reduced-motion setting stops the gallery',true);
 const before=await water.getAttribute('scale');await showModel();
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 record('Reduced motion freezes water',before===await water.getAttribute('scale'));
 await p.close();assert.deepEqual(result.errors,[]);result.status='PASS';console.log(`PASS: ${result.checks.length} green/motion checks`);
}catch(e){result.status='FAIL';result.errors.push(e.stack);process.exitCode=1;console.error(e)}finally{clearTimeout(deadline);await browser.close();result.finishedAt=new Date().toISOString();await writeFile(path.join(out,'green-motion-report.json'),JSON.stringify(result,null,2))}
