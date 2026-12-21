import { encodeParams, type WsParams } from "../src/lib/moodle/params";
import { MOODLE_SITES } from "../src/lib/moodle/sites";

export class MoodleError extends Error {
	constructor(
		message: string,
		readonly code: string
	) {
		super(message);
	}
	get isAuthError() {
		return this.code === "invalidtoken";
	}
}

/** The server only talks to schools in the app's list, never to a URL a client made up. */
export const isKnownSite = (site: string) => MOODLE_SITES.some(s => s.baseUrl === site);

export async function moodleCall<T>(site: string, token: string, wsfunction: string, params: WsParams = {}): Promise<T> {
	if (!isKnownSite(site)) throw new MoodleError("unknown site", "unknownsite");
	const body = encodeParams({ ...params, wstoken: token, wsfunction, moodlewsrestformat: "json" });
	const start = Date.now();
	let res: Response;
	try {
		res = await fetch(`${site}/webservice/rest/server.php?wsfunction=${wsfunction}`, { method: "POST", body });
	} catch (err) {
		console.error("Moodle request failed", { site, wsfunction, elapsedMs: Date.now() - start, status: "network" });
		throw err;
	}
	if (!res.ok) {
		console.error("Moodle request failed", { site, wsfunction, elapsedMs: Date.now() - start, status: res.status });
		throw new MoodleError(`HTTP ${res.status}`, "http");
	}
	const data = (await res.json()) as unknown;
	if (typeof data === "object" && data !== null && "errorcode" in data && ("exception" in data || "error" in data)) {
		const e = data as { errorcode: string; message?: string; error?: string };
		throw new MoodleError(e.message ?? e.error ?? e.errorcode, e.errorcode);
	}
	return data as T;
}

export interface SiteInfo {
	userid: number;
	fullname: string;
	lang?: string;
}

interface BatchResult {
	responses: { error: boolean; data?: string; exception?: string }[];
}

/** Runs several read-only WS calls in one HTTP round trip through tool_mobile_call_external_functions. */
export async function moodleCallMany<T>(site: string, token: string, requests: { fn: string; args: WsParams }[]): Promise<(T | null)[]> {
	if (!requests.length) return [];
	const res = await moodleCall<BatchResult>(site, token, "tool_mobile_call_external_functions", {
		requests: requests.map(r => ({ function: r.fn, arguments: JSON.stringify(r.args), settingfilter: 1, settingfileurl: 1 }))
	});
	return res.responses.map(r => (r.error || !r.data ? null : (JSON.parse(r.data) as T)));
}
