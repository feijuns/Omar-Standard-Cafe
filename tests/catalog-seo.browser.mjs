// Optional integration smoke test; requires Playwright + Chromium.
// All network traffic is local/mocked; no real orders, logins, or D1 mutations.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import '../cloudflare-pages/assets/coffee-catalog.js';
import '../cloudflare-pages/assets/catalog-seo.js';
import { buildCatalog, publicCatalog } from '../cloudflare-pages/lib/catalog-core.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const seed=globalThis.OmarCatalogProducts;
let payload=await publicCatalog(buildCatalog(seed));
let unavailable=false, member=null, orderCalls=0;
const html=await readFile(new URL('../cloudflare-pages/index.html',import.meta.url),'utf8');
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/products'&&!url.searchParams.has('image')){
    res.setHeader('content-type','application/json');res.statusCode=unavailable?503:200;
    return res.end(JSON.stringify(unavailable?{error:'fixture offline'}:payload));
  }
  if(url.pathname==='/api/member/session'){
    res.setHeader('content-type','application/json');return res.end(JSON.stringify({member,lineConfigured:true}));
  }
  if(url.pathname==='/api/orders'){orderCalls++;res.statusCode=400;return res.end('{}');}
  if(url.pathname==='/'){res.setHeader('content-type','text/html; charset=utf-8');return res.end(html.replace('</head>',(unavailable?'':globalThis.OmarCatalogSeo.markup(payload))+'</head>'));}
  if(/^\/assets\/[a-z-]+\.js$/.test(url.pathname)){
    try{const file=await readFile(new URL('../cloudflare-pages'+url.pathname,import.meta.url));res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(file);}catch{}
  }
  res.statusCode=404;res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);
  await page.locator('#productList article').first().waitFor();
  assert.equal(await page.locator('#productList article').count(),23);
  assert.equal(await page.locator('#omar-catalog-jsonld').count(),1);
  assert.equal(await page.locator('#memberNav').innerText(),'會員登入');
  assert.equal(await page.locator('#checkoutMemberLogin').getAttribute('href'),'/api/auth/line/start?returnTo=checkout');
  await page.goto(origin+'/?coffee=bean-02&variant=bean114');
  await page.locator('#coffee-bean-02 [data-variant="bean114"].active').waitFor();
  assert.equal(await page.locator('#cartCount').innerText(),'0');
  await page.locator('#coffee-bean-02 [data-variant="bean227"]').click();
  assert.equal(await page.locator('#cartCount').innerText(),'1');
  assert.equal(await page.locator('#subtotal').innerText(),'560元');
  await page.locator('#cartItems [data-delta="1"]').click();
  assert.equal(await page.locator('#subtotal').innerText(),'1,120元');
  assert.equal(await page.locator('#shippingFee').innerText(),'0元');
  assert.match(await page.locator('#checkoutPreview').innerText(),/酒釀可可/);
  await page.locator('#categoryFilters button').filter({hasText:'綜合濾掛'}).click();
  assert.equal(await page.locator('#productList article').count(),2);
  assert.equal(await page.locator('#omar-catalog-jsonld').count(),1);
  await page.locator('#shippingMethod').selectOption({label:'7-11 店到店'});
  assert.ok((await page.locator('#paymentMethod option').allTextContents()).includes('取貨付款'));
  await page.locator('#paymentMethod').selectOption('LINE PAY');
  assert.match(await page.locator('#checkoutPreview').innerText(),/LINE PAY/);
  console.log('PASS desktop: 23 cards, cart, increment, free shipping, category, 7-11 and LINE PAY, guest member URL');
  payload=await publicCatalog(buildCatalog(seed,[{product_id:'bean-02',listed:0},{product_id:'bean-01',listed:1}]));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>!JSON.parse(document.getElementById('omar-catalog-jsonld').textContent).itemListElement.some(x=>x.item.name==='酒釀可可'));
  assert.equal(await page.locator('#cartCount').innerText(),'0');
  unavailable=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>!document.getElementById('omar-catalog-jsonld')&&!document.querySelector('#productList article'));
  assert.equal(await page.locator('#omar-business-jsonld').count(),1);
  unavailable=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.locator('#omar-catalog-jsonld').waitFor({state:'attached'});
  assert.equal(await page.locator('#omar-catalog-jsonld').count(),1);
  assert.deepEqual(errors,[]);
  console.log('PASS desktop: catalog change reconciles cart, SEO fail-closed on API failure, recovery without duplicate script');
  await context.close();
  payload=await publicCatalog(buildCatalog(seed));
  member={displayName:'測試會員',memberCode:'TEST',profile:{name:'測試會員',phone:'0900000000',email:'test@example.invalid'}};
  const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await mobile.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  const mp=await mobile.newPage();const mobileErrors=[];mp.on('pageerror',e=>mobileErrors.push(e.message));
  await mp.goto(origin+'/?coffee=bean-22&variant=bean114');
  await mp.locator('#productSheet').waitFor();
  assert.match(await mp.locator('#productSheetTitle').innerText(),/碩果·義式配方/);
  assert.equal(await mp.locator('input[name="sheetVariant"][value="bean114"]').getAttribute('checked'),'');
  assert.equal(await mp.locator('#cartCount').innerText(),'0');
  await mp.locator('#sheetQtyPlus').click();
  await mp.locator('#sheetNote').fill('本機測試');
  await mp.locator('#sheetAddButton').click();
  await mp.locator('#productSheetLayer').waitFor({state:'hidden'});
  assert.equal(await mp.locator('#cartCount').innerText(),'2');
  assert.equal(await mp.locator('#subtotal').innerText(),'196元');
  assert.match(await mp.locator('#cartItems').innerText(),/本機測試/);
  assert.equal(await mp.locator('#memberNav').innerText(),'會員中心');
  assert.equal(await mp.locator('#customerName').inputValue(),'測試會員');
  assert.equal(await mp.locator('#omar-catalog-jsonld').count(),1);
  assert.deepEqual(mobileErrors,[]);
  console.log('PASS mobile: deep link, product sheet, variant, quantity, note, cart, simulated member autofill');
  await mobile.close();
  assert.equal(orderCalls,0);
  console.log('PASS no order requests sent; no live member login or payment attempted');
}finally{await browser?.close();server.close();}
