// Transport mechanism fault injection only. This does NOT prove Formspree delivery.
// The primary browser gate exercises the actual unconfigured page without network mocks.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({chromiumSandbox:true,...(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{})});
const deadline=setTimeout(()=>browser.close(),30000);
let checks=0;
try {
 for(const scenario of ['offline','rejected','malformed','unconfirmed','success']){
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const page=await context.newPage();let sent=0,payload='';
  await page.route('**/start-a-project.html',async route=>{
   const response=await route.fetch();const body=(await response.text()).replace('data-formspree-endpoint=""','data-formspree-endpoint="https://formspree.io/f/testendpoint"');
   await route.fulfill({response,body});
  });
  await page.route('https://formspree.io/f/testendpoint',async route=>{
   sent++;payload=(route.request().postDataBuffer()||'').toString('latin1');
   await route.fulfill({status:scenario==='rejected'?422:200,contentType:'application/json',body:scenario==='malformed'?'broken json':JSON.stringify({ok:scenario==='success'})});
  });
  await page.goto(new URL('start-a-project.html',process.env.SITE_URL||'http://127.0.0.1:4184/').href);
  await page.getByLabel('Residential',{exact:true}).check();
  await page.getByLabel('Name (required)',{exact:true}).fill('Mechanism Test');
  await page.getByLabel('Email (required)',{exact:true}).fill('test@example.invalid');
  await page.getByLabel('Phone (optional)',{exact:true}).fill('555-0100');
  await page.getByLabel('Living room',{exact:true}).check();await page.getByLabel('Decor + Styling',{exact:true}).check();
  await page.locator('[name=rooms][value=Other]').check();await page.getByLabel('Describe the space',{exact:true}).fill('Mudroom');
  const png=await page.evaluate(()=>{const c=Object.assign(document.createElement('canvas'),{width:2400,height:1200}),g=c.getContext('2d'),d=g.createImageData(2400,1200);for(let i=0;i<d.data.length;i++)d.data[i]=i%4===3?255:Math.random()*256;g.putImageData(d,0,0);return c.toDataURL('image/png').split(',')[1]});
  const tall=await page.evaluate(()=>{const c=Object.assign(document.createElement('canvas'),{width:450,height:4500}),g=c.getContext('2d'),d=g.createImageData(450,4500);for(let i=0;i<d.data.length;i++)d.data[i]=i%4===3?255:Math.random()*256;g.putImageData(d,0,0);return c.toDataURL('image/png').split(',')[1]});
  await page.setInputFiles('#photos',[{name:'room.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')},{name:'long.png',mimeType:'image/png',buffer:Buffer.from(tall,'base64')}]);
  await page.getByRole('button',{name:'Review inquiry'}).click();
  if(scenario==='offline')await context.setOffline(true);
  await page.getByRole('button',{name:'Send inquiry'}).click();
  if(scenario==='success'){
   await page.locator('#confirmation-panel').waitFor({state:'visible'});
   assert.equal(sent,1);assert.ok(payload.includes('test@example.invalid')&&payload.includes('555-0100'));checks+=2;
   assert.ok(payload.includes('Living room, Other (Mudroom)')&&payload.includes('Decor + Styling'));assert.ok(/name="photo_1"; filename="room\.jpg"/.test(payload)&&payload.includes('image/jpeg')&&payload.length<(Buffer.from(png,'base64').length+Buffer.from(tall,'base64').length)/2,'photo is sent, made smaller');checks+=2;
   const part=payload.slice(payload.indexOf('name="photo_2"'));const bytes=Buffer.from(part.slice(part.indexOf('\r\n\r\n')+4,part.lastIndexOf('\r\n--',part.length-6)),'latin1').toString('base64');
   assert.equal(await page.evaluate(async b=>(await createImageBitmap(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))]))).width,bytes),450,'a long screenshot keeps its width');checks++;
   await page.getByRole('button',{name:'Start over'}).click();assert.equal(await page.getByLabel('Name (required)',{exact:true}).inputValue(),'');assert.equal(await page.locator('.photo-list li').count(),0);checks+=2;
  } else {
   await page.waitForFunction(()=>/offline|could not confirm/.test(document.querySelector('#delivery-status').textContent));
   assert.equal(await page.locator('#confirmation-panel').isVisible(),false);assert.equal(sent,scenario==='offline'?0:1);checks+=2;
   await page.getByRole('button',{name:'Edit details'}).click();assert.equal(await page.getByLabel('Name (required)',{exact:true}).inputValue(),'Mechanism Test');checks++;
  }
  await context.close();
 }
 console.log(`PASS: ${checks} inquiry transport mechanism checks; external delivery remains UNVERIFIED`);
}finally{clearTimeout(deadline);await browser.close()}
