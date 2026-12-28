import { call, getMoodleBaseUrl, getToken, uploadToDraft } from "./client";
import { fileUrl } from "./files";
import type { SiteInfo } from "./types";

/** Resolve at render time so a Moodle token never goes into preferences or the query cache. */
export function avatarUrl(raw: string | undefined, size: number): string {
	if (!raw) return "";
	try {
		const url = new URL(raw.replaceAll("&amp;", "&"), getMoodleBaseUrl() + "/");
		if (!["http:", "https:"].includes(url.protocol)) return "";
		if (/(^|\.)gravatar\.com$/i.test(url.hostname)) {
			// A missing Gravatar should show initials, not the grey silhouette.
			url.search = new URLSearchParams({ s: String(size * 2), d: "404" }).toString();
			return url.href;
		}
		// Moodle's built-in anonymous user images are successful HTTP responses.
		if (/\/(?:theme\/image\.php\/.*|pix\/)u\/f[123](?:\.\w+)?$/.test(url.pathname) || (url.pathname.endsWith("/theme/image.php") && /^u\/f[123]$/.test(url.searchParams.get("image") ?? ""))) return "";
		return fileUrl(url.href);
	} catch {
		return "";
	}
}

/** Some sites return only a placeholder in site info. Keep just our own picture from the profile. */
export async function profilePicture(userid: number, signal: AbortSignal) {
	const users = await call<{ id: number; profileimageurl?: string }[]>("core_user_get_users_by_field", { field: "id", values: [userid] }, signal);
	return users.find(user => user.id === userid)?.profileimageurl ?? "";
}

const UPDATE_PICTURE = "core_user_update_picture";
const PHOTO_REQUEST_TIMEOUT_MS = 30_000;

export function canUpdatePicture(me: Pick<SiteInfo, "uploadfiles" | "functions">) {
	return me.uploadfiles !== 0 && (me.functions?.some(fn => fn.name === UPDATE_PICTURE) ?? true);
}

/** Called only after confirmation. Omitting userid always targets the token owner. */
export async function updatePicture(file: File) {
	const token = getToken();
	const site = getMoodleBaseUrl();
	const draftitemid = Number(await uploadToDraft([file], 0, undefined, PHOTO_REQUEST_TIMEOUT_MS));
	if (!Number.isSafeInteger(draftitemid) || draftitemid <= 0 || token !== getToken() || site !== getMoodleBaseUrl()) throw new Error();
	const result = await call<{ success: boolean; profileimageurl?: string }>(UPDATE_PICTURE, { draftitemid }, AbortSignal.timeout(PHOTO_REQUEST_TIMEOUT_MS));
	if (!result.success || token !== getToken() || site !== getMoodleBaseUrl()) throw new Error();
	return result.profileimageurl;
}
