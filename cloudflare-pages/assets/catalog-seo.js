// Read-only projection of the authoritative /api/products response.
// Shared by Pages middleware and the browser; no separate catalog or prices.
(function (root) {
  'use strict';
  const base = 'https://omar-standard-cafe.pages.dev/';
  const scriptId = 'omar-catalog-jsonld';
  const context = 'https://schema.org';
  const business = base + '#business';
  const fail = () => { throw new Error('Invalid SEO catalog snapshot'); };
  const validText = value => typeof value === 'string' && value.trim().length > 0;
  const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value);
  const imageUrl = image => {
    if (!validText(image)) return undefined;
    try {
      const url = new URL(image, base);
      return url.origin === new URL(base).origin && url.protocol === 'https:' ? url.href : undefined;
    } catch { return undefined; }
  };
  function build(payload) {
    if (payload?.schema !== 'omar-product-catalog-v1' ||
        !/^[a-f0-9]{64}$/.test(payload.revision || '') ||
        !Array.isArray(payload.items) || !payload.items.length ||
        !Array.isArray(payload.hidden)) fail();
    const seenIds = new Set(), seenSkus = new Set(), observedHidden = new Set();
    const entries = [];
    for (const p of payload.items) {
      if (!p || !validId(p.product_id) || seenIds.has(p.product_id) ||
          !validText(p.name_zh) || p.name !== p.name_zh ||
          typeof p.listed !== 'boolean' || !Array.isArray(p.variants) || !p.variants.length) fail();
      seenIds.add(p.product_id);
      const productUrl = base + '?coffee=' + encodeURIComponent(p.product_id);
      const ids = new Set();
      const offers = p.variants.map(v => {
        if (!v || !validId(v.variant_id) || ids.has(v.variant_id) ||
            !validText(v.sku) || seenSkus.has(v.sku) || !validText(v.label) ||
            !Number.isSafeInteger(v.price) || v.price <= 0 || typeof v.sold_out !== 'boolean') fail();
        ids.add(v.variant_id);
        seenSkus.add(v.sku);
        return {
          '@type': 'Offer',
          name: v.label,
          sku: v.sku,
          price: v.price,
          priceCurrency: 'TWD',
          availability: context + (v.sold_out ? '/OutOfStock' : '/InStock'),
          url: productUrl + '&variant=' + encodeURIComponent(v.variant_id),
          seller: {'@id': business}
        };
      });
      if (!p.listed) { observedHidden.add(p.product_id); continue; }
      const description = [p.tastingNotes, p.infoZh].filter(validText).join('｜');
      const image = imageUrl(p.image);
      const product = {
        '@type': 'Product',
        '@id': base + '#coffee-' + p.product_id,
        name: p.name_zh,
        ...(validText(p.name_en) ? {alternateName: p.name_en} : {}),
        ...(description ? {description} : {}),
        ...(validText(p.categoryZh) ? {category: p.categoryZh} : {}),
        ...(image ? {image} : {}),
        brand: {'@type': 'Brand', name: 'Omar Standard Cafe'},
        url: productUrl,
        offers
      };
      entries.push({'@type': 'ListItem', position: entries.length + 1, item: product});
    }
    if (new Set(payload.hidden).size !== payload.hidden.length ||
        observedHidden.size !== payload.hidden.length ||
        payload.hidden.some(id => !observedHidden.has(id))) fail();
    return {
      '@context': context,
      '@type': 'ItemList',
      '@id': base + '#coffee-catalog',
      name: 'Omar Standard Cafe 咖啡豆與濾掛',
      numberOfItems: entries.length,
      itemListElement: entries
    };
  }
  // Escape script termination even if editable product fields contain markup.
  const serialize = data => JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  const markup = payload => '<script id="' + scriptId + '" type="application/ld+json">' + serialize(build(payload)) + '</script>';
  function updateDocument(doc, payload) {
    const old = doc.getElementById(scriptId);
    try {
      const data = build(payload);
      if (!data.numberOfItems) { old?.remove(); return; }
      const script = old || doc.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      script.textContent = serialize(data);
      if (!old) doc.head.appendChild(script);
    } catch (error) {
      old?.remove();
      throw error;
    }
  }
  root.OmarCatalogSeo = Object.freeze({build, serialize, markup, updateDocument});
})(globalThis);
