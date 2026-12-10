window.addEventListener("message", function initialize(event) {
	if (window.parent === window || event.source !== window.parent || event.origin !== location.origin) return;

	window.removeEventListener("message", initialize);
	const { path, title, scriptUrl, websiteId, gaMeasurementId } = event.data || {};
	if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || typeof title !== "string") return;

	const page = new URL(path, location.origin);
	if (page.origin !== location.origin) return;
	page.search = "";
	page.hash = "";
	window.analyticsPage = Object.freeze({ path: page.pathname, url: page.href, title });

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
					window.umami?.track(payload => ({ ...payload, url: page.href, title, referrer: "" }));
				});
			}

			document.head.append(script);
		}
	}

	if (typeof gaMeasurementId === "string" && /^G-[A-Z0-9]+$/.test(gaMeasurementId)) {
		window.dataLayer = [];
		window.gtag = function gtag() {
			window.dataLayer.push(arguments);
		};
		window.gtag("js", new Date());
		window.gtag("config", gaMeasurementId, { send_page_view: false });
		window.gtag("event", "page_view", { page_location: page.href, page_title: title, page_referrer: "" });

		const script = document.createElement("script");
		script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(gaMeasurementId);
		script.referrerPolicy = "no-referrer";
		document.head.append(script);
	}
});
