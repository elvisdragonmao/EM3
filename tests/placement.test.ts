import assert from "node:assert/strict";
import test from "node:test";
import { seal } from "../worker/crypto.ts";
import worker from "../worker/index.ts";
import { moodleCall } from "../worker/moodle.ts";

const TOKEN_KEY = btoa("x".repeat(32));
const url = "https://em3.invalid/api/internal/cron";

test("scheduled jobs await the placed fetch handler and select the right job", async () => {
	const queries: string[] = [];
	const env = {
		TOKEN_KEY,
		SELF: {
			fetch(input, init) {
				assert.equal(input, url);
				return worker.fetch(new Request(input, init), env, {});
			}
		},
		DB: {
			prepare(sql) {
				queries.push(sql);
				return { bind: () => ({ run: async () => ({}), all: async () => ({ results: [] }) }) };
			}
		}
	};
	await worker.scheduled({ cron: "*/5 * * * *" }, env);
	assert.match(queries[0], /sent_notifications/);
	queries.length = 0;
	await worker.scheduled({ cron: "*/15 * * * *" }, env);
	assert.match(queries[0], /grading_releases/);
	await assert.rejects(worker.scheduled({ cron: "unknown" }, env), /Unknown cron/);
	await assert.rejects(worker.scheduled({ cron: "*/5 * * * *" }, { SELF: { fetch: async () => new Response(null, { status: 503 }) }, TOKEN_KEY }), /503/);
});

test("public, unsigned and stale requests cannot trigger scheduled jobs", async () => {
	const post = (target: string, body: string) => worker.fetch(new Request(target, { method: "POST", body }), { TOKEN_KEY }, {});
	const signed = (at: number) => seal(TOKEN_KEY, `em3-cron|${at}|*/15 * * * *`);
	assert.equal((await post("https://e3.emtech.cc/api/internal/cron", await signed(Date.now()))).status, 404);
	assert.equal((await post(url, "invalid")).status, 403);
	assert.equal((await post(url, await signed(Date.now() - 120000))).status, 403);
});

test("Moodle transport logs identify the upstream without logging credentials or parameters", async t => {
	const log = t.mock.method(console, "error", () => {});
	const site = "https://ecourse2.ccu.edu.tw";
	const wsfunction = "core_webservice_get_site_info";
	const request = () => moodleCall(site, "secret", wsfunction, { userid: 123 });
	const fetchMock = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 522 }));
	await assert.rejects(request(), /HTTP 522/);
	fetchMock.mock.mockImplementation(async () => {
		throw new Error("network");
	});
	await assert.rejects(request(), /network/);
	assert.deepEqual(
		log.mock.calls.map(({ arguments: [, entry] }) => ({ ...entry, elapsedMs: typeof entry.elapsedMs })),
		[522, "network"].map(status => ({ site, wsfunction, elapsedMs: "number", status }))
	);
});
