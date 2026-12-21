import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import '../cloudflare-pages/assets/coffee-catalog.js';
import '../cloudflare-pages/assets/catalog-seo.js';
import { buildCatalog, publicCatalog } from '../cloudflare-pages/lib/catalog-core.mjs';
import { onRequest } from '../cloudflare-pages/functions/_middleware.js';

const { build, markup, updateDocument } = globalThis.OmarCatalogSeo;
const seed = globalThis.OmarCatalogProducts;
export const edit = {
  name: '碩果·義式配方', englishName: 'Espresso Blend', tastingNotes: '草莓、果乾、堅果',
  recommendation: '推薦給想要有果香但仍穩定適合牛奶的義式客人。',
  infoZh: '巴西 & 衣索比亞 / 中深焙 / 配方 配方', infoEn: 'Brazil & Ethiopia Blend Blend',
  halfPoundPrice: 195, dripPrice: 17
};
export const makePayload = (states = [], edits = [{id:'bean-22',details:JSON.stringify(edit),has_image:1}], products = seed) =>
  publicCatalog(buildCatalog(products, states, edits));
const fixture = await makePayload();
const base = 'https://omar-standard-cafe.pages.dev/';
const list = build(fixture);
const get = (data,id) => data.itemListElement.find(x => x.item['@id'] === base+'#coffee-'+id)?.item;
test('12/21 public catalog revision, 23 listed, 108 offers; no hidden entries', () => {
  assert.equal(fixture.revision,'6a395f7228f19fbcc27804b7d6e341b7af4077127cba78e3edbe6e76bb164c59');
  assert.equal(fixture.items.length,26);
  assert.equal(list.numberOfItems,23);
  assert.equal(list.itemListElement.flatMap(x=>x.item.offers).length,108);
  for (const id of ['bean-01','bean-07','bean-11']) assert.equal(get(list,id),undefined);
  for (const row of fixture.items.filter(p=>p.listed)){
    const node=get(list,row.product_id);
    assert.equal(node.name,row.name_zh);
    assert.equal(node.url,base+'?coffee='+row.product_id);
    assert.deepEqual(node.offers.map(v=>[v.name,v.sku,v.price,v.priceCurrency,v.availability]),row.variants.map(v=>[v.label,v.sku,v.price,'TWD','https://schema.org/'+(v.sold_out?'OutOfStock':'InStock')]));
  }
});
test('edited image and assorted offerings use the live source', () => {
  assert.equal(get(list,'bean-22').image,base+'api/products?image=bean-22');
  assert.deepEqual(get(list,'bean-22').offers.map(x=>x.price),[195,98,17,170,190]);
  assert.deepEqual(get(list,'assorted-drip-10').offers.map(x=>x.price),[380,400]);
  assert.deepEqual(get(list,'assorted-drip-32').offers.map(x=>x.price),[1000]);
});
test('listing and price changes update immediately on new snapshots',async()=>{
  const updated=build(await makePayload([{product_id:'bean-01',listed:1},{product_id:'bean-02',listed:0}],[{id:'bean-22',details:JSON.stringify({...edit,name:'測試品名',halfPoundPrice:201,dripPrice:19}),has_image:1}]));
  assert.ok(get(updated,'bean-01'));assert.equal(get(updated,'bean-02'),undefined);
  assert.equal(get(updated,'bean-22').name,'測試品名');
  assert.deepEqual(get(updated,'bean-22').offers.map(x=>x.price),[201,101,19,190,210]);
});
test('sold out variant stays non-purchasable',async()=>{
  const p=structuredClone(fixture);p.items.find(x=>x.product_id==='bean-02').variants[0].sold_out=true;
  assert.equal(get(build(p),'bean-02').offers[0].availability,'https://schema.org/OutOfStock');
});
test('invalid envelopes, inconsistent hidden status, duplicate SKUs and invalid prices fail closed',()=>{
  const bads=[{},null,{...fixture,hidden:[]},{...fixture,items:[]},structuredClone(fixture),structuredClone(fixture),structuredClone(fixture),structuredClone(fixture)];
  bads[4].items[0].variants[0].price=-1;
  bads[5].items[1].variants[0].sku=bads[5].items[0].variants[0].sku;
  bads[6].items[1].listed='true';
  bads[7].items[1].variants[0].sold_out=null;
  for(const p of bads) assert.throws(()=>build(p));
});
test('script breakout escaping and external image rejection',()=>{
  const p=structuredClone(fixture);const row=p.items.find(x=>x.product_id==='bean-02');
  row.name=row.name_zh='</script><script>alert(1)</script>';row.image='https://other.invalid/track';
  const html=markup(p);
  assert.equal((html.match(/<\/script>/g)||[]).length,1);
  assert.equal(get(JSON.parse(html.slice(html.indexOf('>')+1,html.lastIndexOf('</script>'))),'bean-02').name,row.name);
  assert.equal(get(build(p),'bean-02').image,undefined);
});
test('browser refresh replaces the existing script, failure removes stale markup',()=>{
  let node=null;
  const doc={getElementById:()=>node,createElement:()=>({remove(){node=null;}}),head:{appendChild(s){node=s;}}};
  updateDocument(doc,fixture);const first=node;assert.equal(JSON.parse(first.textContent).numberOfItems,23);
  updateDocument(doc,fixture);assert.equal(node,first);
  assert.throws(()=>updateDocument(doc,{}));assert.equal(node,null);
});
test('static title, canonical, OG and business graph present once',async()=>{
  const html=await readFile(new URL('../cloudflare-pages/index.html',import.meta.url),'utf8');
  for(const pattern of [/<title>/g,/name="description"/g,/rel="canonical"/g,/property="og:title"/g,/property="og:description"/g,/property="og:url"/g,/property="og:image"/g,/id="omar-business-jsonld"/g])assert.equal((html.match(pattern)||[]).length,1);
  const m=html.match(/id="omar-business-jsonld">([\s\S]*?)<\/script>/);
  const graph=JSON.parse(m[1]);assert.equal(graph['@graph'][0].address.addressLocality,'楊梅區');
  assert.equal(graph['@graph'][1].publisher['@id'],graph['@graph'][0]['@id']);
});
// Small HTMLRewriter contract stub: exercises the actual middleware code,
// not a substitute deployment or a real Cloudflare runtime.
globalThis.HTMLRewriter=class {
  on(selector,handler){assert.equal(selector,'head');this.handler=handler;return this;}
  transform(res){let addition='';this.handler.element({append(s,opts){assert.equal(opts.html,true);addition+=s;}});
    return new Response(res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({transform(chunk,ctl){ctl.enqueue(chunk.replace('</head>',addition+'</head>'));}})).pipeThrough(new TextEncoderStream()),{status:res.status,headers:res.headers});
  }
};
export const fakeDb = (rows=[{kind:'edit',id:'bean-22',listed:null,details:JSON.stringify(edit),has_image:1}])=>({prepare(sql){return {async run(){assert.match(sql,/CREATE TABLE IF NOT EXISTS/);},async all(){assert.match(sql,/UNION ALL SELECT/);return {results:rows};}}}});
const request=async(path,db=fakeDb(),method='GET',contentType='text/html')=>onRequest({request:new Request(base+path,{method}),env:{DB:db},next:async()=>new Response('<html><head></head><body>Existing content</body></html>',{headers:{'content-type':contentType}})});
test('middleware injects product markup and preserves existing icon plus content',async()=>{
  for(const path of ['', 'index.html','?coffee=bean-22']){
    const r=await request(path);const html=await r.text();
    assert.equal(r.headers.get('cache-control'),'no-store');
    assert.match(html,/omar-light.svg/);assert.match(html,/omar-catalog-jsonld/);assert.match(html,/Existing content/);
    const data=JSON.parse(html.match(/id="omar-catalog-jsonld" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(data,list);
  }
});
test('database failure leaves business HTML and icon, not stale products',async()=>{
  const r=await request('',{prepare(){throw Error('offline');}});const html=await r.text();
  assert.match(html,/Existing content/);assert.match(html,/omar-light.svg/);assert.doesNotMatch(html,/omar-catalog-jsonld/);
});
test('account, admin, API, non-GET routes do not receive product markup',async()=>{
  for(const path of ['account','account.html','admin','admin.html','api/products']){
    const r=await request(path,{prepare(){throw Error('do not read catalog');}});const html=await r.text();
    assert.doesNotMatch(html,/omar-catalog-jsonld/);
    if(path.startsWith('admin'))assert.match(html,/omar-dark.svg/);
    if(path.startsWith('account'))assert.match(html,/omar-light.svg/);
  }
  assert.doesNotMatch(await (await request('',fakeDb(),'POST')).text(),/omar-catalog-jsonld/);
});
