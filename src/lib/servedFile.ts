import { serviceWorker } from "./sw";

// Must match FILES and FILE_PATH in public/sw.js.
const CACHE = "em3-files-v1";
const PATH = "__file/";
// A tab opened from an earlier preview may still save from its URL, so keep a few.
const KEEP = 10;

/**
 * Serves a generated file from EM3's own origin at a path that ends in its name.
 * Browser PDF viewers name a saved copy after the URL, so a blob: URL saves as a
 * random UUID. The service worker answers these paths from Cache Storage.
 * Resolves to null when no service worker serves them; use a blob: URL then.
 */
export async function serveFile(blob: Blob, name: string): Promise<string | null> {
	if (!("caches" in window) || !("serviceWorker" in navigator)) return null;
	try {
		await controlled();
		// The extended Content-Disposition parameter also requires escaping '()*.
		const encodedName = encodeURIComponent(name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
		const url = new URL(`${PATH}${crypto.randomUUID()}/${encodedName}`, new URL("./", location.href)).href;
		const cache = await caches.open(CACHE);
		await cache.put(
			url,
			new Response(blob, {
				headers: {
					"content-type": blob.type || "application/octet-stream",
					"content-length": String(blob.size),
					"content-disposition": `inline; filename*=UTF-8''${encodedName}`,
					"x-em3-file": "1"
				}
			})
		);
		const keys = await cache.keys();
		await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP)).map(k => cache.delete(k)));
		// Without the worker, the path falls through to the SPA's index.html.
		const res = await fetch(url, { cache: "no-store" });
		await res.body?.cancel();
		if (res.headers.get("x-em3-file") === "1") return url;
		await cache.delete(url);
	} catch {
		// Cache Storage can be off (private windows) or full; the blob: URL still works.
	}
	return null;
}

/** Waits until the service worker controls this page, so its fetches go through it. */
async function controlled() {
	const sw = navigator.serviceWorker;
	if (sw.controller) return;
	// A first registration claims the page right after it activates.
	const claimed = new Promise<void>(resolve => sw.addEventListener("controllerchange", () => resolve(), { once: true }));
	// `ready` never settles when registration is blocked, so give up after a moment.
	const timeout = new Promise<void>(resolve => setTimeout(resolve, 3000));
	await Promise.race([serviceWorker().then(() => (sw.controller ? undefined : claimed)), timeout]);
}
