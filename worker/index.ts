// EM3 server: serves the static app and the /api routes of the server version (DESIGN.md, 伺服器版).

import { routes as authRoutes } from "./auth";
import { open, seal } from "./crypto";
import type { Env } from "./env";
import { routes as gradingRoutes, runReleases } from "./grading";
import { assertSameOrigin, HttpError, json, type Route } from "./http";
import { handleMcp } from "./mcp";
import { routes as mcpTokenRoutes } from "./mcp/auth";
import { handleMcpFileDownload } from "./mcp/files";
import { routes as notifyRoutes, runReminders } from "./notify";
import { routes as nycuRoutes } from "./nycu";
import { routes as prefsRoutes } from "./prefs";

const ROUTES: Route[] = [...authRoutes, ...prefsRoutes, ...nycuRoutes, ...notifyRoutes, ...gradingRoutes, ...mcpTokenRoutes];

async function handleApi(req: Request, env: Env, exec: ExecutionContext, url: URL): Promise<Response> {
	try {
		assertSameOrigin(req, url, env);
		if (url.pathname === "/api/mcp") return await handleMcp(req, env, exec, url);
		if (url.pathname.startsWith("/api/mcp/files/")) return await handleMcpFileDownload(req, env, url);
		for (const r of ROUTES) {
			const m = r.method === req.method ? r.path.exec(url.pathname) : null;
			if (m) return await r.handler({ req, env, url, params: m.groups ?? {}, waitUntil: p => exec.waitUntil(p) });
		}
		throw new HttpError(404, "not found");
	} catch (err) {
		if (err instanceof HttpError) return json({ error: err.message }, err.status);
		console.error(err);
		return json({ error: "internal error" }, 500);
	}
}

// Placement applies to the default fetch handler only. Use a private URL and
// authenticate the job in the body so public requests cannot trigger a run.
const CRON_URL = "https://em3.invalid/api/internal/cron";
const JOBS = new Map<string, (env: Env) => Promise<unknown>>([
	["*/5 * * * *", runReminders],
	["*/15 * * * *", runReleases]
]);

async function handleCron(req: Request, env: Env) {
	const payload = await open(env.TOKEN_KEY, await req.text()).catch(() => "");
	const [scope, issued, cron] = payload.split("|");
	const job = JOBS.get(cron);
	if (scope !== "em3-cron" || !job || !(Math.abs(Date.now() - Number(issued)) < 60000)) return new Response(null, { status: 403 });
	await job(env);
	return new Response(null, { status: 204 });
}

export default {
	async fetch(req, env, exec) {
		if (req.url === CRON_URL && req.method === "POST") return handleCron(req, env);
		const url = new URL(req.url);
		if (url.pathname.startsWith("/.well-known/oauth-") || url.pathname === "/.well-known/openid-configuration") return json({ error: "not found" }, 404);
		if (url.pathname.startsWith("/api/")) return handleApi(req, env, exec, url);
		return env.ASSETS.fetch(req);
	},
	async scheduled(event, env) {
		if (!JOBS.has(event.cron)) throw new Error("Unknown cron schedule");
		const body = await seal(env.TOKEN_KEY, `em3-cron|${Date.now()}|${event.cron}`);
		const response = await env.SELF.fetch(CRON_URL, { method: "POST", body, redirect: "manual" });
		if (response.status !== 204) throw new Error(`Scheduled job failed (HTTP ${response.status})`);
	}
} satisfies ExportedHandler<Env>;
