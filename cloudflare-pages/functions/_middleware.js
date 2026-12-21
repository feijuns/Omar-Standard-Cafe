import '../assets/catalog-seo.js';
import { catalogResponse } from '../lib/product-catalog.js';

async function releaseMiddleware(context) {
  const {pathname}=new URL(context.request.url);
  const pages=new Set(['/','/index.html','/account','/account.html','/admin','/admin.html']);
  const response=await context.next();
  if(context.request.method!=='GET'||!pages.has(pathname)||response.status!==200||
     !response.headers.get('content-type')?.includes('text/html'))return response;
  const variant=pathname.startsWith('/admin')?'dark':'light';
  const storefront=pathname==='/'||pathname==='/index.html';
  let catalogMarkup='';
  if(storefront){
    try {
      const payload=await catalogResponse(context.env.DB);
      if(payload.items.some(product=>product.listed)){
        catalogMarkup=globalThis.OmarCatalogSeo.markup(payload);
      }
    } catch {
      // Fail closed for product markup only; keep the existing storefront usable.
    }
  }
  const transformed=new HTMLRewriter().on('head',{element(head){
    head.append(`<link rel="icon" href="/brand-icons/omar-${variant}.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/brand-icons/omar-${variant}.png">`,{html:true});
    if(catalogMarkup)head.append(catalogMarkup,{html:true});
  }}).transform(response);
  if(!storefront)return transformed;
  // Initial HTML contains live prices/listing state, not a cached snapshot.
  const headers=new Headers(transformed.headers);
  headers.set('cache-control','no-store');
  return new Response(transformed.body,{status:transformed.status,statusText:transformed.statusText,headers});
}


// REVIEW BRANCH ONLY. Never merge this adapter to main.
// Uses an immutable public-catalog fixture matching revision 6a395f... on 2026-12-21.
// Production D1, order handlers, authentication and secrets are never accessed.
import { onRequestGet as productRead } from './api/products.js';
import { onRequest as feedRead } from './api/product-feed.js';

const edit = {
  name:'碩果·義式配方',englishName:'Espresso Blend',tastingNotes:'草莓、果乾、堅果',
  recommendation:'推薦給想要有果香但仍穩定適合牛奶的義式客人。',
  infoZh:'巴西 & 衣索比亞 / 中深焙 / 配方 配方',infoEn:'Brazil & Ethiopia Blend Blend',
  halfPoundPrice:195,dripPrice:17
};
const publicFixture = Object.freeze({
  prepare(sql) {
    if (/^CREATE TABLE IF NOT EXISTS product_(availability|edits) /i.test(sql)){
      return {run:async()=>({success:true})};
    }
    if (sql.includes("SELECT 'availability' AS kind") && sql.includes("UNION ALL SELECT 'edit' AS kind")){
      return {all:async()=>({results:[{kind:'edit',id:'bean-22',listed:null,details:JSON.stringify(edit),has_image:1}]})};
    }
    throw new Error('Preview fixture rejects unknown statements');
  }
});

function safeResponse(response){
  const headers=new Headers(response.headers);
  headers.set('X-Robots-Tag','noindex, nofollow, noarchive');
  headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
const deny=(message,status=403)=>Response.json({error:message},{status});
export async function onRequest(context){
  const req=context.request,url=new URL(req.url),path=url.pathname;
  // Never execute operational API handlers or access context.env / context.data.
  if (!['GET','HEAD'].includes(req.method))return safeResponse(deny('驗收站禁止正式寫入',405));
  if(path==='/api/products'){
    if(url.searchParams.has('image')){
      if(url.searchParams.get('image')!=='bean-22')return safeResponse(deny('Not found',404));
      return safeResponse(Response.redirect('https://omar-standard-cafe.pages.dev/api/products?image=bean-22',302));
    }
    return safeResponse(await productRead({env:{DB:publicFixture},request:req}));
  }
  if(path==='/api/product-feed') return safeResponse(await feedRead({env:{},request:req}));
  if(path==='/api/member/session'){
    let demo=false;
    try {const referer=new URL(req.headers.get('referer'));demo=referer.origin===url.origin&&referer.searchParams.get('previewMember')==='1';}catch{}
    const member=demo?{displayName:'測試會員',memberCode:'PREVIEW',profile:{name:'測試會員',phone:'0900000000',email:'test@example.invalid'}}:null;
    return safeResponse(Response.json({member,lineConfigured:true}));
  }
  if(path==='/robots.txt')return safeResponse(new Response('User-agent: *\nDisallow: /\n',{headers:{'content-type':'text/plain'}}));
  if(path==='/'||path==='/index.html'){
    const response=await releaseMiddleware({request:req,env:{DB:publicFixture},next:()=>context.next()});
    if(!response.headers.get('content-type')?.includes('text/html'))return safeResponse(response);
    const banner='<div role="status" style="padding:9px 14px;background:#303a44;color:white;text-align:center;font:14px system-ui">OMAR RC2 驗收預覽｜商品快照，不連正式會員、訂單或付款；請勿輸入真實個資。</div>';
    return safeResponse(new HTMLRewriter().on('body',{element(el){el.prepend(banner,{html:true});}}).transform(response));
  }
  if(/^\/(assets|brand-icons|fonts)\//.test(path)||path==='/favicon.ico')return safeResponse(await context.next());
  return safeResponse(deny('驗收站：正式登入、會員、管理與訂單功能未連線'));
}
