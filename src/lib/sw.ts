/** EM3's service worker registration, registering it first when the page has none. */
export async function serviceWorker() {
	const existing = await navigator.serviceWorker.getRegistration();
	if (existing) return existing;
	// The production build registers sw.js at startup; the dev server doesn't, so register it here.
	// `?dev` keeps its caching off, which would otherwise serve stale Vite modules.
	await navigator.serviceWorker.register(import.meta.env.DEV ? "./sw.js?dev" : "./sw.js");
	return navigator.serviceWorker.ready;
}
