// EM3 server: serves the static app and the /api routes of the server version (DESIGN.md, 伺服器版).

import { routes as authRoutes } from "./auth";
import { open, seal } from "./crypto";
import type { Env, ReminderBatch } from "./env";
import { routes as gradingRoutes, runReleases } from "./grading";
import { assertSameOrigin, HttpError, json, type Route } from "./http";
import { routes as notifyRoutes, runReminders, processReminders } from "./notify";
import { routes as nycuRoutes } from "./nycu";
import { routes as prefsRoutes } from "./prefs";

const ROUTES: Route[] = [...authRoutes, ...prefsRoutes, ...nycuRoutes, ...notifyRoutes, ...gradingRoutes];

async function handleApi(req: Request, env: Env, exec: ExecutionContext, url: URL): Promise<Response> {
	try {
		assertSameOrigin(req, url, env);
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
	if (scope === "em3-batch" && Math.abs(Date.now() - Number(issued)) < 60000) {
		const complete = await processReminders(env, JSON.parse(cron));
		return new Response(null, { status: complete ? 204 : 503 });
	}
	const job = JOBS.get(cron);
	if (scope !== "em3-cron" || !job || !(Math.abs(Date.now() - Number(issued)) < 60000)) return new Response(null, { status: 403 });
	await job(env);
	return new Response(null, { status: 204 });
}

export default {
	async fetch(req, env, exec) {
		if (req.url === CRON_URL && req.method === "POST") return handleCron(req, env);
		const url = new URL(req.url);
		if (url.pathname.startsWith("/api/")) return handleApi(req, env, exec, url);
		return env.ASSETS.fetch(req);
	},
	async queue(batch, env) {
		// max_batch_size=1: never share a subrequest budget across messages.
		if (batch.messages.length !== 1) throw new Error("Expected one reminder batch");
		const [message] = batch.messages;
		const body = await seal(env.TOKEN_KEY, `em3-batch|${Date.now()}|${JSON.stringify(message.body)}`);
		const res = await env.SELF.fetch(CRON_URL, { method: "POST", body, redirect: "manual" });
		if (res.status !== 204) {
			if (message.attempts < 2) message.retry({ delaySeconds: 45 });
			else console.error("reminder retry exhausted", { status: res.status });
		}
	},
	async scheduled(event, env) {
		if (!JOBS.has(event.cron)) throw new Error("Unknown cron schedule");
		const body = await seal(env.TOKEN_KEY, `em3-cron|${Date.now()}|${event.cron}`);
		const response = await env.SELF.fetch(CRON_URL, { method: "POST", body, redirect: "manual" });
		if (response.status !== 204) throw new Error(`Scheduled job failed (HTTP ${response.status})`);
	}
} satisfies ExportedHandler<Env, ReminderBatch>;
