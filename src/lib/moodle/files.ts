import DOMPurify from "dompurify";
import { getMoodleBaseUrl, getToken } from "./client";
import { moodleUrl } from "./site";

// Files in WS responses point at /webservice/pluginfile.php and need the token
// appended. Rich text embeds the browser-session form (/pluginfile.php), which
// a token-only client cannot load, so those are rewritten too.

export function fileUrl(url: string, opts: { download?: boolean } = {}): string {
	if (!url) return url;
	const baseUrl = getMoodleBaseUrl();
	const base = new URL(baseUrl);
	const rootPath = base.pathname.replace(/\/$/, "");
	let u: URL;
	try {
		u = new URL(url, `${baseUrl}/`);
	} catch {
		return url;
	}
	if (u.origin !== base.origin) return url;
	const pluginPath = `${rootPath}/pluginfile.php`;
	const webservicePluginPath = `${rootPath}/webservice/pluginfile.php`;
	// Sites with slash arguments disabled put the file path in the query string.
	const matches = (path: string) => u.pathname.startsWith(path + "/") || (u.pathname === path && u.searchParams.has("file"));
	if (matches(pluginPath)) u.pathname = `${rootPath}/webservice${u.pathname.slice(rootPath.length)}`;
	if (matches(webservicePluginPath)) {
		const token = getToken();
		if (token) u.searchParams.set("token", token);
		if (opts.download) u.searchParams.set("forcedownload", "1");
		else u.searchParams.delete("forcedownload");
	}
	return u.toString();
}

/** Link to the same page on the configured Moodle site. */
export const moodleLink = (path: string) => moodleUrl(getMoodleBaseUrl(), path);
/** @deprecated Use moodleLink. Kept while feature modules migrate their wording. */
export const e3Link = moodleLink;

let hooked = false;

/** Sanitises E3 HTML and makes its links and images work outside E3. */
export function cleanHtml(html: string): string {
	if (!hooked) {
		hooked = true;
		DOMPurify.addHook("afterSanitizeAttributes", node => {
			if (node instanceof HTMLAnchorElement) {
				node.setAttribute("target", "_blank");
				node.setAttribute("rel", "noopener noreferrer");
				const href = node.getAttribute("href");
				if (href) node.setAttribute("href", fileUrl(href));
			}
			if (node instanceof HTMLImageElement || node instanceof HTMLSourceElement || node instanceof HTMLVideoElement) {
				const src = node.getAttribute("src");
				if (src) node.setAttribute("src", fileUrl(src));
				node.setAttribute("loading", "lazy");
			}
			// Inline styles from Word pastes fight every theme; keep only alignment.
			if (node instanceof HTMLElement && node.hasAttribute("style")) {
				const align = node.style.textAlign;
				node.removeAttribute("style");
				if (align) node.style.textAlign = align;
			}
		});
	}
	return DOMPurify.sanitize(html, { ADD_TAGS: ["iframe"], ADD_ATTR: ["target", "allowfullscreen", "frameborder"], FORBID_TAGS: ["style", "font"] });
}

/** Plain-text preview of an HTML snippet. */
export function htmlToText(html: string, max = 160): string {
	const doc = new DOMParser().parseFromString(html, "text/html");
	const text = (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
	return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

export function humanSize(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function fileExt(name: string) {
	const i = name.lastIndexOf(".");
	return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** Turns bare URLs in HTML text into links (people often paste them as plain text). */
export function linkify(html: string) {
	return html.replace(/(^|[\s>（(「])(https?:\/\/[^\s<>"）)」]+)/g, '$1<a href="$2">$2</a>');
}
