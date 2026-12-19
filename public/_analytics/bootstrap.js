let config;
let umamiPending = [];
function deliver(hit) {
	const { url, title, name } = hit;
	window.umami.track(payload => ({ ...payload, url, title, referrer: "", ...(name ? { name } : {}) }));
}

function configure({ scriptUrl, websiteId, gaMeasurementId }) {
	if (scriptUrl) {
		let source;
		try {
			source = new URL(scriptUrl);
		} catch {
			// Ignore invalid URLs, while allowing the independently configured GA tag.
		}
		if (source?.protocol === "https:" && !source.username && !source.password) {
			const script = document.createElement("script");
			script.src = source.href;
			script.referrerPolicy = "no-referrer";
			if (websiteId) {
				script.dataset.websiteId = websiteId;
				script.dataset.domains = location.hostname;
				script.dataset.autoTrack = "false";
				script.dataset.excludeSearch = "true";
				script.dataset.excludeHash = "true";
				script.addEventListener("load", () => {
					if (window.umami) for (const hit of umamiPending.splice(0)) deliver(hit);
				});
			} else umamiPending = null;
			document.head.append(script);
		}
	} else umamiPending = null;

	if (typeof gaMeasurementId === "string" && /^G-[A-Z0-9]+$/.test(gaMeasurementId)) {
		window.dataLayer = [];
		window.gtag = function gtag() {
			window.dataLayer.push(arguments);
		};
		window.gtag("js", new Date());
		window.gtag("config", gaMeasurementId, { send_page_view: false });
		const script = document.createElement("script");
		script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(gaMeasurementId);
		script.referrerPolicy = "no-referrer";
		document.head.append(script);
	}
}

window.addEventListener("message", event => {
	if (window.parent === window || event.source !== window.parent || event.origin !== location.origin) return;
	if (!config && !window.analyticsPage) {
		config = event.data;
		return;
	}
	const { path, title, name } = event.data || {};
	if (typeof path !== "string" || !/^\/[a-z-]+$/.test(path) || title !== "EM3 · " + path.slice(1)) return;
	if (name !== undefined && (typeof name !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(name))) return;
	const url = location.origin + path;
	window.analyticsPage = Object.freeze({ path, url, title });
	if (config) {
		configure(config);
		config = undefined;
	}
	const hit = { url, title, name };
	if (window.umami) deliver(hit);
	else if (umamiPending && umamiPending.length < 50) umamiPending.push(hit);
	window.gtag?.("event", name || "page_view", { page_location: url, page_title: title, page_referrer: "" });
});
