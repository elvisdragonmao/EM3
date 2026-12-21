import { type User, userToken } from "../auth";
import { b64, b64url, utf8 } from "../crypto";
import type { Env } from "../env";
import { HttpError } from "../http";

export const FILE_TICKET_TTL_MS = 10 * 60_000;

interface FileTicketPayload {
	u: number;
	t: number;
	f: string;
	n: string;
	e: number;
}

const HKDF_INFO = utf8("em3-mcp-file-ticket");
const hmacKeys = new Map<string, Promise<CryptoKey>>();
function hmacKey(secret: string) {
	let key = hmacKeys.get(secret);
	if (!key) {
		key = (async () => {
			const baseKey = await crypto.subtle.importKey("raw", b64.decode(secret), "HKDF", false, ["deriveKey"]);
			return crypto.subtle.deriveKey(
				{ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: HKDF_INFO },
				baseKey,
				{ name: "HMAC", hash: "SHA-256", length: 256 },
				false,
				["sign", "verify"]
			);
		})();
		hmacKeys.set(secret, key);
	}
	return key;
}

/** Creates an HMAC-signed, 10-minute download token bound to a specific user, MCP token, and Moodle file URL. */
export async function signFileTicket(secret: string, userId: number, tokenId: number, fileurl: string, filename: string, now = Date.now()): Promise<string> {
	const payload: FileTicketPayload = { u: userId, t: tokenId, f: fileurl, n: filename, e: now + FILE_TICKET_TTL_MS };
	const data = b64url.encode(utf8(JSON.stringify(payload)));
	const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(data)));
	return `${data}.${b64url.encode(sig)}`;
}

/** Verifies a download ticket and returns its payload, or throws HttpError. */
export async function verifyFileTicket(secret: string, nonce: string, now = Date.now()): Promise<FileTicketPayload> {
	const dot = nonce.indexOf(".");
	if (dot <= 0 || dot === nonce.length - 1) throw new HttpError(400, "invalid download token");
	const data = nonce.slice(0, dot);
	const sigB64 = nonce.slice(dot + 1);
	let sig: Uint8Array<ArrayBuffer>;
	try {
		sig = b64url.decode(sigB64);
	} catch {
		throw new HttpError(400, "invalid download token");
	}
	const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), sig, utf8(data));
	if (!valid) throw new HttpError(403, "invalid download signature");

	let payload: FileTicketPayload;
	try {
		payload = JSON.parse(new TextDecoder().decode(b64url.decode(data))) as FileTicketPayload;
	} catch {
		throw new HttpError(400, "malformed download token");
	}
	if (
		typeof payload.u !== "number" ||
		typeof payload.t !== "number" ||
		typeof payload.f !== "string" ||
		typeof payload.n !== "string" ||
		typeof payload.e !== "number"
	) {
		throw new HttpError(400, "malformed download token");
	}
	if (payload.e <= now) throw new HttpError(410, "download link expired");
	return payload;
}

/** Rewrites a Moodle file URL to `/webservice/pluginfile.php` on the user's site and attaches the token. */
export function buildAuthedMoodleFileUrl(site: string, rawUrl: string, token: string): string {
	const base = new URL(site);
	const target = new URL(rawUrl, `${site}/`);
	if (target.origin !== base.origin) throw new HttpError(403, "file URL origin mismatch");
	const rootPath = base.pathname.replace(/\/$/, "");
	const pluginPath = `${rootPath}/pluginfile.php/`;
	const wsPluginPath = `${rootPath}/webservice/pluginfile.php/`;
	if (target.pathname.startsWith(pluginPath)) {
		target.pathname = `${rootPath}/webservice${target.pathname.slice(rootPath.length)}`;
	}
	if (!target.pathname.startsWith(wsPluginPath)) {
		throw new HttpError(403, "unsupported Moodle file path");
	}
	target.searchParams.set("token", token);
	return target.toString();
}

/** Detects Moodle's HTTP 200 JSON error responses (e.g. `missingparam` when token is missing/invalid). */
export function isMoodleJsonError(text: string): string | null {
	try {
		const data = JSON.parse(text) as unknown;
		if (typeof data === "object" && data !== null && "errorcode" in data && ("exception" in data || "error" in data)) {
			const e = data as { errorcode: string; message?: string; error?: string };
			return e.message ?? e.error ?? e.errorcode;
		}
	} catch {
		// Not JSON.
	}
	return null;
}

function contentDisposition(name: string): string {
	const cleaned = name.replace(/["\\\r\n]/g, "_");
	const ascii = cleaned.replace(/[^\x20-\x7e]/g, "_");
	const utf8Name = encodeURIComponent(cleaned).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
	return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8Name}`;
}

export async function handleMcpFileDownload(req: Request, env: Env, url: URL): Promise<Response> {
	if (req.method !== "GET") throw new HttpError(405, "method not allowed");
	const nonce = url.pathname.slice("/api/mcp/files/".length);
	if (!nonce || nonce.includes("/")) throw new HttpError(404, "not found");

	const payload = await verifyFileTicket(env.TOKEN_KEY, nonce);
	const activeToken = await env.DB.prepare("SELECT id FROM mcp_tokens WHERE id = ? AND user_id = ? AND expires_at > ?")
		.bind(payload.t, payload.u, Date.now())
		.first<{ id: number }>();
	if (!activeToken) throw new HttpError(401, "MCP token revoked or expired");
	const user = await env.DB.prepare("SELECT id, site, moodle_userid, fullname, token, token_ok, locale FROM users WHERE id = ?").bind(payload.u).first<User>();
	if (!user) throw new HttpError(404, "user not found");
	if (!user.token_ok) throw new HttpError(401, "EM3 Moodle token expired");

	const token = await userToken(env, user);
	const authedUrl = buildAuthedMoodleFileUrl(user.site, payload.f, token);
	const upstream = await fetch(authedUrl, { redirect: "manual" });

	if (upstream.status >= 300 && upstream.status < 400) {
		throw new HttpError(502, "Moodle redirected file download");
	}
	if (!upstream.ok) {
		throw new HttpError(502, `Moodle file download failed (HTTP ${upstream.status})`);
	}

	const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
	if (contentType.includes("application/json")) {
		const text = await upstream.text();
		const moodleErr = isMoodleJsonError(text);
		if (moodleErr) throw new HttpError(502, `Moodle error: ${moodleErr}`);
		return new Response(text, {
			status: 200,
			headers: {
				"content-type": contentType,
				"content-disposition": contentDisposition(payload.n),
				"x-content-type-options": "nosniff",
				"cache-control": "no-store"
			}
		});
	}

	return new Response(upstream.body, {
		status: 200,
		headers: {
			"content-type": contentType,
			"content-disposition": contentDisposition(payload.n),
			"x-content-type-options": "nosniff",
			"cache-control": "no-store"
		}
	});
}
