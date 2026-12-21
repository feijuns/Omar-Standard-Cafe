// Candidate hosted feed endpoint. Disabled by default; confirmation of the
// Taiwan/TWD integration AND explicit enablement are required before serving.
import { catalogResponse } from '../../lib/product-catalog.js';
import { buildProductFeed, asCsv, asJsonl } from '../../lib/product-feed.mjs';

export async function onRequest({env,request}) {
  const headers = new Headers({
    'cache-control':'no-store',
    'x-content-type-options':'nosniff',
    'x-robots-tag':'noindex'
  });
  const headOnly = request.method === 'HEAD';
  function error(message,status) {
    headers.set('content-type','application/json; charset=utf-8');
    return new Response(headOnly ? null : JSON.stringify({error:message}),{status,headers});
  }
  if (request.method !== 'GET' && !headOnly) {
    headers.set('allow','GET, HEAD');
    return error('method_not_allowed',405);
  }
  if (env.OMAR_OPENAI_FEED_ENABLED !== 'true' || env.OMAR_OPENAI_FEED_TW_CONFIRMED !== 'true')
    return error('feed_not_enabled_for_confirmed_market',503);
  const url=new URL(request.url);
  const format=url.searchParams.get('format') || 'csv';
  if (!['csv','jsonl'].includes(format)) return error('unsupported_format',400);
  try {
    const feed=buildProductFeed(await catalogResponse(env.DB));
    headers.set('x-catalog-revision',feed.revision);
    headers.set('x-omar-feed-row-count',String(feed.rows.length));
    headers.set('x-omar-feed-excluded-count',String(feed.excluded.length));
    // A partial full-snapshot could remove products at ingestion. Require explicit
    // approval for known image gaps before a partial feed is ever served.
    const approvedGapIds = new Set(['assorted-drip-10','assorted-drip-32']);
    const approvedGaps = env.OMAR_OPENAI_FEED_ALLOW_ASSORTED_IMAGE_GAPS === 'true' &&
      feed.excluded.every(row => approvedGapIds.has(row.product_id));
    if (!feed.rows.length || (feed.excluded.length && !approvedGaps))
      return error('feed_incomplete_review_required',503);
    headers.set('content-type',format==='csv'?'text/csv; charset=utf-8':'application/x-ndjson; charset=utf-8');
    headers.set('content-disposition','inline; filename="omar-product-feed.' + format + '"');
    return new Response(headOnly ? null : (format==='csv'?asCsv(feed.rows):asJsonl(feed.rows)),{headers});
  } catch {
    return error('catalog_unavailable',503);
  }
}
