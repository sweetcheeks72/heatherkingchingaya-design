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
   sent++;payload=route.request().postData();
   await route.fulfill({status:scenario==='rejected'?422:200,contentType:'application/json',body:scenario==='malformed'?'broken json':JSON.stringify({ok:scenario==='success'})});
  });
  await page.goto(new URL('start-a-project.html',process.env.SITE_URL||'http://127.0.0.1:4184/').href);
  await page.getByLabel('Residential',{exact:true}).check();
  await page.getByLabel('Name (required)',{exact:true}).fill('Mechanism Test');
  await page.getByLabel('Email (required)',{exact:true}).fill('test@example.invalid');
  await page.getByLabel('Phone (optional)',{exact:true}).fill('555-0100');
  await page.getByRole('button',{name:'Review inquiry'}).click();
  if(scenario==='offline')await context.setOffline(true);
  await page.getByRole('button',{name:'Send inquiry'}).click();
  if(scenario==='success'){
   await page.locator('#confirmation-panel').waitFor({state:'visible'});
   assert.equal(sent,1);assert.ok(payload.includes('test@example.invalid')&&payload.includes('555-0100'));checks+=2;
   await page.getByRole('button',{name:'Start over'}).click();assert.equal(await page.getByLabel('Name (required)',{exact:true}).inputValue(),'');checks++;
  } else {
   await page.waitForFunction(()=>/offline|could not confirm/.test(document.querySelector('#delivery-status').textContent));
   assert.equal(await page.locator('#confirmation-panel').isVisible(),false);assert.equal(sent,scenario==='offline'?0:1);checks+=2;
   await page.getByRole('button',{name:'Edit details'}).click();assert.equal(await page.getByLabel('Name (required)',{exact:true}).inputValue(),'Mechanism Test');checks++;
  }
  await context.close();
 }
 console.log(`PASS: ${checks} inquiry transport mechanism checks; external delivery remains UNVERIFIED`);
}finally{clearTimeout(deadline);await browser.close()}
