import { requireUser, type User } from "../auth";
import { b64url, randomBytes, sha256Hex } from "../crypto";
import type { Env } from "../env";
import { HttpError, json, readJson, route } from "../http";

export const TOKEN_PREFIX = "em3_mcp_";
const MAX_TOKENS_PER_USER = 10;
const MAX_NAME_LEN = 64;
const READ_DEFAULT_DAYS = 90;
const SUBMIT_DEFAULT_DAYS = 7;
const SUBMIT_MAX_DAYS = 30;
const MAX_EXPIRY_DAYS = 365;
const MAX_AUTO_RENEW_TOTAL_DAYS = 365;
const LAST_USED_THROTTLE_MS = 60_000;

export interface McpTokenRecord {
	id: number;
	name: string;
	tokenPrefix: string;
	canSubmit: boolean;
	autoRenew: boolean;
	ttlDays: number;
	lastUsedAt: number | null;
	expiresAt: number;
	createdAt: number;
}

interface TokenRow {
	id: number;
	name: string;
	token_prefix: string;
	can_submit: number;
	auto_renew: number;
	ttl_days: number;
	last_used_at: number | null;
	expires_at: number;
	created_at: number;
}

interface AuthRow extends User {
	token_id: number;
	can_submit: number;
	auto_renew: number;
	ttl_days: number;
	last_used_at: number | null;
	expires_at: number;
	created_at: number;
}

export interface McpAuth {
	tokenId: number;
	canSubmit: boolean;
	user: User;
}

const toRecord = (r: TokenRow): McpTokenRecord => ({
	id: r.id,
	name: r.name,
	tokenPrefix: r.token_prefix,
	canSubmit: !!r.can_submit,
	autoRenew: !!r.auto_renew,
	ttlDays: r.ttl_days,
	lastUsedAt: r.last_used_at,
	expiresAt: r.expires_at,
	createdAt: r.created_at
});

/**
 * Authenticates an MCP request strictly via `Authorization: Bearer em3_mcp_...`.
 * Cookies are never consulted so browser sessions cannot be used as MCP credentials.
 */
export async function authenticateMcp(req: Request, env: Env, waitUntil: (p: Promise<unknown>) => void): Promise<McpAuth | null> {
	const header = req.headers.get("authorization");
	if (!header) return null;
	const match = /^Bearer\s+(.+)$/i.exec(header.trim());
	if (!match) return null;
	const raw = match[1].trim();
	if (!raw.startsWith(TOKEN_PREFIX)) return null;

	const now = Date.now();
	const hash = await sha256Hex(raw);
	const row = await env.DB.prepare(
		`SELECT t.id AS token_id, t.can_submit, t.auto_renew, t.ttl_days, t.last_used_at, t.expires_at, t.created_at,
		        u.id, u.site, u.moodle_userid, u.fullname, u.token, u.token_ok, u.locale
		 FROM mcp_tokens t
		 JOIN users u ON u.id = t.user_id
		 WHERE t.token_hash = ? AND t.expires_at > ?`
	)
		.bind(hash, now)
		.first<AuthRow>();
	if (!row) return null;

	const shouldTouch = !row.last_used_at || now - row.last_used_at > LAST_USED_THROTTLE_MS;
	const ttlMs = Math.max(1, Math.min(row.ttl_days || READ_DEFAULT_DAYS, MAX_EXPIRY_DAYS)) * 86400_000;
	const hardCap = row.created_at + MAX_AUTO_RENEW_TOTAL_DAYS * 86400_000;
	const nextExpiresAt = Math.min(now + ttlMs, hardCap);
	const shouldRenew = !!row.auto_renew && !row.can_submit && row.expires_at - now < ttlMs / 2 && nextExpiresAt > row.expires_at;

	if (shouldRenew) {
		waitUntil(env.DB.prepare("UPDATE mcp_tokens SET last_used_at = ?, expires_at = ? WHERE id = ?").bind(now, nextExpiresAt, row.token_id).run());
	} else if (shouldTouch) {
		waitUntil(env.DB.prepare("UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?").bind(now, row.token_id).run());
	}

	return {
		tokenId: row.token_id,
		canSubmit: !!row.can_submit,
		user: {
			id: row.id,
			site: row.site,
			moodle_userid: row.moodle_userid,
			fullname: row.fullname,
			token: row.token,
			token_ok: row.token_ok,
			locale: row.locale
		}
	};
}

export const routes = [
	route("GET", "/api/mcp/tokens", async ctx => {
		const user = await requireUser(ctx);
		const { results } = await ctx.env.DB.prepare(
			"SELECT id, name, token_prefix, can_submit, auto_renew, ttl_days, last_used_at, expires_at, created_at FROM mcp_tokens WHERE user_id = ? ORDER BY created_at DESC, id DESC"
		)
			.bind(user.id)
			.all<TokenRow>();
		return json({ tokens: (results ?? []).map(toRecord) });
	}),

	route("POST", "/api/mcp/tokens", async ctx => {
		const user = await requireUser(ctx);
		const body = await readJson<{ name?: unknown; canSubmit?: unknown; expiresInDays?: unknown; autoRenew?: unknown }>(ctx.req);
		const name = typeof body.name === "string" ? body.name.trim() : "";
		if (!name || name.length > MAX_NAME_LEN) throw new HttpError(400, "invalid token name");

		const canSubmit = body.canSubmit === true;
		const autoRenew = body.autoRenew === true;
		if (canSubmit && autoRenew) throw new HttpError(400, "autoRenew is only allowed for read-only tokens");
		const defaultDays = canSubmit ? SUBMIT_DEFAULT_DAYS : READ_DEFAULT_DAYS;
		const maxDays = canSubmit ? SUBMIT_MAX_DAYS : MAX_EXPIRY_DAYS;
		let days = defaultDays;
		if (body.expiresInDays !== undefined) {
			if (typeof body.expiresInDays !== "number" || !Number.isInteger(body.expiresInDays) || body.expiresInDays < 1 || body.expiresInDays > maxDays) {
				throw new HttpError(400, "invalid expiresInDays");
			}
			days = body.expiresInDays;
		}

		const now = Date.now();
		ctx.waitUntil(ctx.env.DB.prepare("DELETE FROM mcp_tokens WHERE user_id = ? AND expires_at <= ?").bind(user.id, now).run());
		const countRow = await ctx.env.DB.prepare("SELECT COUNT(*) AS n FROM mcp_tokens WHERE user_id = ? AND expires_at > ?").bind(user.id, now).first<{ n: number }>();
		if ((countRow?.n ?? 0) >= MAX_TOKENS_PER_USER) throw new HttpError(400, "token limit reached");

		const secret = b64url.encode(randomBytes(32));
		const raw = `${TOKEN_PREFIX}${secret}`;
		const prefix = secret.slice(0, 8);
		const hash = await sha256Hex(raw);
		const expiresAt = now + days * 86400_000;

		const row = await ctx.env.DB.prepare(
			`INSERT INTO mcp_tokens (user_id, name, token_hash, token_prefix, can_submit, auto_renew, ttl_days, expires_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
			 RETURNING id, name, token_prefix, can_submit, auto_renew, ttl_days, last_used_at, expires_at, created_at`
		)
			.bind(user.id, name, hash, prefix, canSubmit ? 1 : 0, autoRenew ? 1 : 0, days, expiresAt, now)
			.first<TokenRow>();

		return json({ token: raw, record: toRecord(row!) }, 201);
	}),

	route("DELETE", "/api/mcp/tokens/:id", async ctx => {
		const user = await requireUser(ctx);
		const id = Number(ctx.params.id);
		if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "invalid token id");
		const res = await ctx.env.DB.prepare("DELETE FROM mcp_tokens WHERE id = ? AND user_id = ?").bind(id, user.id).run();
		if (!res.meta.changes) throw new HttpError(404, "token not found");
		return json({ ok: true });
	})
];
