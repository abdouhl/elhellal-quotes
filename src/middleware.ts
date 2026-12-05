import { defineMiddleware } from 'astro:middleware';

// Cache-Control on an SSR response doesn't stop the Worker from running on the
// next request: Workers sit in front of Cloudflare's cache. So the SSR tag
// pages keep their rendered HTML in the edge Cache API themselves and serve
// repeat hits from it, skipping the shard fetch, JSON parse and render.
// Only responses that opt in with s-maxage are stored (the tag page sets it
// after its 404 branch, so misses are never cached).
type Runtime = { ctx?: { waitUntil(p: Promise<unknown>): void } };

export const onRequest = defineMiddleware(async (context, next) => {
    const edgeCache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    if (context.isPrerendered || context.request.method !== 'GET' || !edgeCache) return next();

    const key = new Request(context.url.toString(), { method: 'GET' });
    const hit = await edgeCache.match(key);
    if (hit) return hit;

    const response = await next();
    if (response.status === 200 && /s-maxage=\d+/.test(response.headers.get('Cache-Control') || '')) {
        const put = edgeCache.put(key, response.clone());
        const ctx = (context.locals as { runtime?: Runtime }).runtime?.ctx;
        if (ctx) ctx.waitUntil(put);
        else await put;
    }
    return response;
});
