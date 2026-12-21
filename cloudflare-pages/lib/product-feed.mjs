// Read-only OpenAI discovery-feed projection. No prices, stock or names are stored here.
// Market support is verified outside this module; never pretend OMAR serves the US.
import '../assets/catalog-seo.js';
const BASE = 'https://omar-standard-cafe.pages.dev/';
const BRAND = 'Omar Standard Cafe';
const text = v => typeof v === 'string' ? v.replace(/\uFEFF/g,'').trim() : '';
const image = (p) => {
  // Product photo/art must be the public item image, never a generic brand logo.
  const value = text(p.image);
  if (!value) return null;
  let url;
  try { url = new URL(value, BASE); } catch { return null; }
  if (url.protocol !== 'https:' || url.origin !== new URL(BASE).origin || url.username || url.password || url.hash) return null;
  if (url.pathname === '/api/products' &&
      url.searchParams.size === 1 && url.searchParams.get('image') === p.product_id) return url.href;
  if (/^\/assets\/[A-Za-z0-9_-]+\.(webp|png|jpg|jpeg)$/i.test(url.pathname) && !url.search &&
      url.pathname.split('/').pop().split('.')[0] === p.product_id) return url.href;
  return null;
};
export const FIELDS = Object.freeze([
  'item_id','title','description','url','brand','seller_name','image_url','price','availability',
  'target_countries','store_country','seller_url','group_id','listing_has_variations','variant_dict',
  'offer_id','product_category','is_eligible_search','is_eligible_checkout','is_ads_eligible'
]);

export function buildProductFeed(payload) {
  // Validate the complete authoritative envelope, IDs, names, variant price/status,
  // duplicate SKUs and hidden-list agreement using the shared storefront projection.
  globalThis.OmarCatalogSeo.build(payload);
  const rows = [], excluded = [], hidden = [];
  for (const p of payload.items) {
    if (!p.listed) { hidden.push(p.product_id); continue; }
    const imageUrl = image(p);
    for (const v of p.variants) {
      if (v.sku !== p.product_id + ':' + v.variant_id) throw new Error('Catalog SKU mismatch');
      // A missing required image is made visible in the report, never silently
      // substituted with a generic logo. All listed SKUs stay in the storefront.
      if (!imageUrl) {
        excluded.push({product_id:p.product_id,item_id:v.sku,name:p.name_zh,variant:v.label,price:v.price,
          reason:'missing_product_image'});
        continue;
      }
      const title = p.name_zh + '｜' + v.label;
      const description = [
        p.name_zh + '；規格：' + v.label,
        text(p.tastingNotes) && '風味：' + text(p.tastingNotes),
        text(p.infoZh) && '豆款資訊：' + text(p.infoZh)
      ].filter(Boolean).join('。');
      const url = new URL(BASE);
      url.searchParams.set('coffee', p.product_id);
      url.searchParams.set('variant', v.variant_id);
      const row = {
        item_id: v.sku, title, description, url: url.href,
        brand: BRAND, seller_name: BRAND, image_url: imageUrl,
        price: String(v.price) + ' TWD', availability: v.sold_out ? 'out_of_stock' : 'in_stock',
        target_countries: ['TW'], store_country: 'TW', seller_url: BASE,
        offer_id: 'omar:' + v.sku,
        product_category: '食品與飲料 > 咖啡',
        is_eligible_search: true, is_eligible_checkout: false, is_ads_eligible: false
      };
      if (p.variants.length > 1) {
        row.group_id = p.product_id;
        row.listing_has_variations = true;
        row.variant_dict = {'規格': v.label};
      }
      if ([...title].length > 150 || [...description].length > 5000) throw new Error('Feed text exceeds supported length');
      rows.push(row);
    }
  }
  return {revision:payload.revision, rows, excluded, hidden,
    listedProducts:payload.items.filter(p => p.listed).length,
    listedVariants:payload.items.filter(p => p.listed).reduce((n,p) => n + p.variants.length,0)};
}

export function asJsonl(rows) {
  return rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
}
const cell = value => {
  if (value === undefined || value === null) return '""';
  // Single-market country code in CSV; JSON objects use escaped JSON in a cell.
  if (Array.isArray(value)) value = value.join(',');
  else if (typeof value === 'object') value = JSON.stringify(value);
  return '"' + String(value).replace(/"/g,'""') + '"';
};
export function asCsv(rows) {
  return [FIELDS.join(','), ...rows.map(row => FIELDS.map(key => cell(row[key])).join(','))].join('\r\n') + '\r\n';
}
