import '../assets/catalog-seo.js';
import { catalogResponse } from '../lib/product-catalog.js';

export async function onRequest(context) {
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
