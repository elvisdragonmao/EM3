export function trackPageview(path: string, title: string) {
	const domain = import.meta.env.VITE_ANALYTICS_DOMAIN?.trim();
	const scriptUrl = import.meta.env.VITE_ANALYTICS_SCRIPT_URL?.trim();
	const websiteId = import.meta.env.VITE_UMAMI_WEBSITE_ID?.trim();
	const gaMeasurementId = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim();

	if (!import.meta.env.PROD || (!scriptUrl && !gaMeasurementId) || (domain && location.hostname !== domain)) return;
	if (navigator.doNotTrack === "1" || String(navigator.doNotTrack) === "yes" || document.querySelector("[data-analytics-frame]")) return;

	const frame = document.createElement("iframe");
	frame.hidden = true;
	frame.title = "Analytics";
	frame.setAttribute("sandbox", "allow-scripts");
	frame.setAttribute("data-analytics-frame", "");
	frame.referrerPolicy = "no-referrer";
	frame.src = new URL("_analytics/", new URL(import.meta.env.BASE_URL, location.href)).href;
	frame.addEventListener(
		"load",
		() => {
			// Sandboxed documents have an opaque origin, so this message targets
			// this frame's window directly and only contains public page metadata.
			frame.contentWindow?.postMessage({ path, title, scriptUrl, websiteId, gaMeasurementId }, "*");
		},
		{ once: true }
	);
	document.body.append(frame);
}
