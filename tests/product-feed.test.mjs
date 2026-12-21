import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../cloudflare-pages/assets/coffee-catalog.js';
import '../cloudflare-pages/assets/catalog-client.js';
import { buildCatalog, publicCatalog } from '../cloudflare-pages/lib/catalog-core.mjs';
import { FIELDS, buildProductFeed, asCsv, asJsonl } from '../cloudflare-pages/lib/product-feed.mjs';
import { onRequest } from '../cloudflare-pages/functions/api/product-feed.js';

const seed=globalThis.OmarCatalogProducts;
const edit={
  name:'碩果·義式配方',englishName:'Espresso Blend',tastingNotes:'草莓、果乾、堅果',
  recommendation:'推薦給想要有果香但仍穩定適合牛奶的義式客人。',
  infoZh:'巴西 & 衣索比亞 / 中深焙 / 配方 配方',infoEn:'Brazil & Ethiopia Blend Blend',
  halfPoundPrice:195,dripPrice:17
};
const edits=[{id:'bean-22',details:JSON.stringify(edit),has_image:1}];
const snap=(states=[], changes=edits, products=seed)=>publicCatalog(buildCatalog(products,states,changes));
const payload=await snap();
const feed=buildProductFeed(payload);
const row=id=>feed.rows.find(r=>r.item_id===id);
const origin='https://omar-standard-cafe.pages.dev';
const allVariants=payload.items.filter(p=>p.listed).flatMap(p=>p.variants.map(v=>({p,v})));

test('actual catalog revision, 108 checkout variants partitioned into 105 feed rows and 3 known image gaps',()=>{
  assert.equal(payload.revision,'6a395f7228f19fbcc27804b7d6e341b7af4077127cba78e3edbe6e76bb164c59');
  assert.equal(feed.listedProducts,23);
  assert.equal(feed.listedVariants,108);
  assert.equal(feed.rows.length,105);
  assert.equal(feed.excluded.length,3);
  assert.deepEqual(feed.excluded.map(x=>x.item_id),[
    'assorted-drip-10:assorted10Bag','assorted-drip-10:assorted10Box','assorted-drip-32:assorted32Bag'
  ]);
  assert.equal(new Set([...feed.rows.map(x=>x.item_id),...feed.excluded.map(x=>x.item_id)]).size,108);
  assert.deepEqual(feed.hidden,['bean-01','bean-07','bean-11']);
});
test('all emitted names, descriptions, variant labels, IDs, stock, currency, image and URL match the catalog',()=>{
  const linked=new Map(allVariants.map(({p,v})=>[v.sku,{p,v}]));
  const seen=new Set(),offers=new Set();
  for(const r of feed.rows){
    const {p,v}=linked.get(r.item_id);
    assert.equal(r.title,p.name_zh+'｜'+v.label);
    assert.ok(r.description.includes(p.name_zh)&&r.description.includes(v.label));
    assert.ok(r.description.includes(p.tastingNotes.replace(/\uFEFF/g,'').trim())&&r.description.includes(p.infoZh.replace(/\uFEFF/g,'').trim()));
    assert.equal(r.price,v.price+' TWD');
    assert.equal(r.availability,v.sold_out?'out_of_stock':'in_stock');
    assert.equal(r.image_url,new URL(p.image,origin+'/').href);
    assert.equal(r.group_id,p.product_id);
    assert.notEqual(r.group_id,r.item_id);
    assert.equal(r.listing_has_variations,true);
    assert.deepEqual(r.variant_dict,{'規格':v.label});
    assert.equal(r.brand,'Omar Standard Cafe');assert.equal(r.seller_name,r.brand);assert.equal(r.seller_url,origin+'/');
    assert.deepEqual(r.target_countries,['TW']);assert.equal(r.store_country,'TW');
    assert.equal(r.is_eligible_search,true);assert.equal(r.is_eligible_checkout,false);assert.equal(r.is_ads_eligible,false);
    assert.equal(r.offer_id,'omar:'+v.sku);
    assert.ok(!seen.has(r.item_id)&&!offers.has(r.offer_id));
    seen.add(r.item_id);offers.add(r.offer_id);
    assert.equal(new URL(r.url).searchParams.get('coffee'),p.product_id);
    assert.equal(new URL(r.url).searchParams.get('variant'),v.variant_id);
    assert.ok(!Object.hasOwn(r,'star_rating')&&!Object.hasOwn(r,'gtin')&&!Object.hasOwn(r,'return_policy')&&!Object.hasOwn(r,'shipping_price'));
    for(const field of ['item_id','title','description','url','brand','seller_name','image_url','price','availability','target_countries','store_country'])assert.ok(r[field]);
  }
});
test('one coffee, five actual selectable spec prices; edited product photo retained',()=>{
  assert.deepEqual(feed.rows.filter(r=>r.group_id==='bean-18').map(x=>x.price),['380 TWD','190 TWD','33 TWD','330 TWD','350 TWD']);
  assert.equal(row('bean-22:bean114').price,'98 TWD');
  assert.equal(row('bean-22:bean114').image_url,origin+'/api/products?image=bean-22');
  assert.equal(row('bean-18:bean114').url,origin+'/?coffee=bean-18&variant=bean114');
});
test('stable SKU, group, offer and deep link survive name, price and artwork edits; listing changes do not invent rows',async()=>{
  const updated=buildProductFeed(await snap([{product_id:'bean-01',listed:1},{product_id:'bean-02',listed:0}],
    [{id:'bean-22',details:JSON.stringify({...edit,name:'新名稱',halfPoundPrice:201,dripPrice:19}),has_image:1}]));
  assert.equal(updated.rows.length,105);
  assert.ok(updated.rows.some(x=>x.item_id==='bean-01:bean227'));
  assert.ok(!updated.rows.some(x=>x.group_id==='bean-02'));
  const after=updated.rows.find(r=>r.item_id==='bean-22:bean114'),before=row(after.item_id);
  assert.equal(after.price,'101 TWD');assert.equal(after.title,'新名稱｜咖啡豆 / 114克');
  for(const key of ['item_id','group_id','offer_id','url'])assert.equal(before[key],after[key]);
});
test('sold-out visible variants remain honest; no offsite links or source logo substituted',()=>{
  const p=structuredClone(payload),item=p.items.find(x=>x.product_id==='bean-18');
  item.variants[1].sold_out=true;
  assert.equal(buildProductFeed(p).rows.find(x=>x.item_id==='bean-18:bean114').availability,'out_of_stock');
  item.image='https://other.invalid/track.jpg';
  let result=buildProductFeed(p);assert.equal(result.rows.length,100);assert.equal(result.excluded.length,8);
  item.image='./assets/logo-main-transparent.png';
  assert.equal(buildProductFeed(p).excluded.length,8);
  item.image='./assets/bean-02.webp';assert.equal(buildProductFeed(p).excluded.length,8);
});
test('future genuine assorted item image can be included only when supplied by the shared catalog',()=>{
  const p=structuredClone(payload);
  p.items.find(x=>x.product_id==='assorted-drip-10').image='./assets/assorted-drip-10.webp';
  p.items.find(x=>x.product_id==='assorted-drip-32').image='./assets/assorted-drip-32.webp';
  const r=buildProductFeed(p);
  assert.equal(r.rows.length,108);assert.equal(r.excluded.length,0);
  const one=r.rows.find(x=>x.item_id==='assorted-drip-32:assorted32Bag');
  assert.equal(one.price,'1000 TWD');assert.ok(!Object.hasOwn(one,'group_id'));
});
test('invalid envelope, malformed stock, negative price and mismatched SKU fail closed',()=>{
  for(const mutate of [
    p=>p.schema='wrong',
    p=>p.hidden=[],
    p=>p.items[1].variants[0].price=-1,
    p=>p.items[1].variants[0].sold_out='false',
    p=>p.items[1].variants[0].sku='invented'
  ]){const p=structuredClone(payload);mutate(p);assert.throws(()=>buildProductFeed(p));}
});
function parseCsv(csv){
  // Small test-only RFC4180 reader; checks quoting and row boundaries independently.
  const records=[];let row=[],cell='',quoted=false;
  for(let i=0;i<csv.length;i++){
    const c=csv[i];
    if(quoted){if(c==='"'&&csv[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}
    else if(c==='"'){assert.equal(cell,'');quoted=true;}
    else if(c===','){row.push(cell);cell='';}
    else if(c==='\r'&&csv[i+1]==='\n'){row.push(cell);records.push(row);row=[];cell='';i++;}
    else cell+=c;
  }
  assert.equal(quoted,false);assert.equal(row.length,0);assert.equal(cell,'');
  return records;
}
test('CSV and JSONL preserve Traditional Chinese, quotes, commas, line breaks and variant JSON; equal row counts',()=>{
  const j=asJsonl(feed.rows).trimEnd().split('\n').map(JSON.parse);
  assert.deepEqual(j,feed.rows);
  const records=parseCsv(asCsv(feed.rows));assert.deepEqual(records[0],FIELDS);
  assert.equal(records.length,106);
  records.slice(1).forEach((r,i)=>{
    assert.equal(r.length,FIELDS.length);
    assert.equal(r[FIELDS.indexOf('item_id')],feed.rows[i].item_id);
    assert.equal(r[FIELDS.indexOf('price')],feed.rows[i].price);
    assert.deepEqual(JSON.parse(r[FIELDS.indexOf('variant_dict')]),feed.rows[i].variant_dict);
    assert.equal(r[FIELDS.indexOf('target_countries')],'TW');
    assert.equal(r[FIELDS.indexOf('is_ads_eligible')],'false');
  });
  const custom={...feed.rows[0],description:'風味："玫瑰",茶\n果乾'};
  assert.equal(parseCsv(asCsv([custom]))[1][FIELDS.indexOf('description')],custom.description);
});
test('all SEO Offer URLs and Feed URLs match exact SKU links',()=>{
  const links=new Map(globalThis.OmarCatalogSeo.build(payload).itemListElement.flatMap(x=>x.item.offers.map(v=>[v.sku,v.url])));
  for(const r of feed.rows)assert.equal(links.get(r.item_id),r.url);
});
const {resolveProductLink}=globalThis.OmarCatalogClient;
const productVariants=p=>p.variants.map(v=>({id:v.variant_id,label:v.label,price:v.price,soldOut:v.sold_out}));
const listed=payload.items.filter(p=>p.listed);
test('deep links resolve all listed SKUs by stable ID, not label or price',()=>{
  for(const {p,v} of allVariants){
    assert.deepEqual(resolveProductLink('?coffee='+p.product_id+'&variant='+v.variant_id,listed,productVariants),{
      status:'variant',productId:p.product_id,variantId:v.variant_id
    });
  }
  assert.deepEqual(resolveProductLink('?coffee=bean-18',listed,productVariants),{status:'product',productId:'bean-18'});
  assert.equal(resolveProductLink('?foo=1',listed,productVariants),null);
});
test('hidden, unknown variant, invalid and sold-out URLs never fall back to a different price/spec',()=>{
  assert.deepEqual(resolveProductLink('?coffee=bean-01&variant=bean114',listed,productVariants),{status:'unavailable',productId:'bean-01'});
  assert.deepEqual(resolveProductLink('?coffee=bean-18&variant=missing',listed,productVariants),{status:'invalid-variant',productId:'bean-18'});
  assert.deepEqual(resolveProductLink('?coffee=%3Cscript%3E&variant=bean114',listed,productVariants),{status:'unavailable',productId:'<script>'});
  const p=structuredClone(listed);p.find(x=>x.product_id==='bean-18').variants[1].sold_out=true;
  assert.deepEqual(resolveProductLink('?coffee=bean-18&variant=bean114',p,productVariants),{status:'sold-out',productId:'bean-18',variantId:'bean114'});
});
function fakeDb(rows=[{kind:'edit',id:'bean-22',listed:null,details:JSON.stringify(edit),has_image:1}]){
  let reads=0,writes=0;
  return {get reads(){return reads;},get writes(){return writes;},prepare(sql){return {
    async run(){assert.match(sql,/^CREATE TABLE IF NOT EXISTS/);writes++;},
    async all(){assert.match(sql,/UNION ALL SELECT/);reads++;return {results:rows};}
  };}};
}
const enable={OMAR_OPENAI_FEED_ENABLED:'true',OMAR_OPENAI_FEED_TW_CONFIRMED:'true'};
const partial={...enable,OMAR_OPENAI_FEED_ALLOW_ASSORTED_IMAGE_GAPS:'true'};
const fetchFeed=(env={},query='',method='GET')=>onRequest({env,request:new Request(origin+'/api/product-feed'+query,{method})});
test('feed has no data or DB access without explicit enablement and confirmed TW market',async()=>{
  const DB=fakeDb();
  for(const flags of [{},{OMAR_OPENAI_FEED_ENABLED:'true'},{OMAR_OPENAI_FEED_TW_CONFIRMED:'true'},{...enable,OMAR_OPENAI_FEED_TW_CONFIRMED:'false'}]){
    const r=await fetchFeed({DB,...flags});assert.equal(r.status,503);assert.equal((await r.json()).error,'feed_not_enabled_for_confirmed_market');
    assert.equal(r.headers.get('cache-control'),'no-store');
  }
  assert.equal(DB.reads,0);assert.equal(DB.writes,0);
});
test('full snapshot refuses incomplete image data unless explicitly approved; no unexpected bean omissions',async()=>{
  const db=fakeDb();
  const r=await fetchFeed({...enable,DB:db});assert.equal(r.status,503);
  assert.equal(r.headers.get('x-omar-feed-excluded-count'),'3');
  assert.equal((await r.json()).error,'feed_incomplete_review_required');
  const missingPhoto=await fetchFeed({...partial,DB:fakeDb([])});
  assert.equal(missingPhoto.status,503);assert.equal(missingPhoto.headers.get('x-omar-feed-excluded-count'),'8');
});
test('hypothetically permitted hosted CSV and JSONL return the same snapshot, no stale caching',async()=>{
  const db=fakeDb();
  assert.equal(db.writes,0);
  const r=await fetchFeed({...partial,DB:db});assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/^text\/csv/);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(r.headers.get('x-robots-tag'),'noindex');
  assert.equal(r.headers.get('x-catalog-revision'),payload.revision);
  assert.equal(r.headers.get('x-omar-feed-row-count'),'105');
  assert.equal(r.headers.get('x-omar-feed-excluded-count'),'3');
  assert.equal(await r.text(),asCsv(feed.rows));
  const j=await fetchFeed({...partial,DB:db},'?format=jsonl');
  assert.equal(j.status,200);assert.match(j.headers.get('content-type'),/ndjson/);assert.equal(await j.text(),asJsonl(feed.rows));
  assert.equal(db.reads,2);assert.equal(db.writes,4); // only existing ensure-table idempotent calls; no business data changes
});
test('unsupported format and write methods reject early; HEAD correct; DB errors return 503 not empty success',async()=>{
  const DB=fakeDb();
  const invalid=await fetchFeed({...partial,DB},'?format=xml');assert.equal(invalid.status,400);
  const post=await fetchFeed({...partial,DB},'','POST');assert.equal(post.status,405);assert.equal(post.headers.get('allow'),'GET, HEAD');
  assert.equal(DB.reads,0);
  const h=await fetchFeed({...partial,DB},'','HEAD');assert.equal(h.status,200);assert.equal(await h.text(),'');
  const offline=await fetchFeed({...partial,DB:{prepare(){throw Error('offline');}}});
  assert.equal(offline.status,503);assert.equal((await offline.json()).error,'catalog_unavailable');
});
