import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { seal } from "../worker/crypto.ts";
import worker from "../worker/index.ts";

async function fixture(t, n, withPush = false) {
	const fixed = Date.now();
	t.mock.method(Date, "now", () => fixed);
	const sql = new DatabaseSync(":memory:");
	t.after(() => sql.close());
	for (const file of readdirSync("migrations")
		.filter(x => x.endsWith(".sql"))
		.sort())
		sql.exec(readFileSync("migrations/" + file, "utf8"));
	const TOKEN_KEY = btoa("Q".repeat(32));
	const token = await seal(TOKEN_KEY, "test-token");
	const webhook = await seal(TOKEN_KEY, "https://discord.com/api/webhooks/mock");
	for (let i = 1; i <= n; i++) {
		sql.prepare("INSERT INTO users(id,site,moodle_userid,fullname,token,created_at,updated_at) VALUES(?, 'https://ecourse2.ccu.edu.tw',?,'Test',?,0,0)").run(i, i, token);
		sql.prepare("INSERT INTO notify_settings(user_id,enabled,new_activities,discord_webhook,updated_at) VALUES(?,1,1,?,0)").run(i, webhook);
	}
	const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
	const pub = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
	const priv = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d;
	if (withPush) {
		sql.exec("UPDATE notify_settings SET activity_snapshot='[]'");
		for (let i = 1; i <= n; i++)
			sql.prepare("INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,0)").run(i, "https://fcm.googleapis.com/" + i, pub, "BTBZMqHH6r4Tts7J_aSIgg");
	}
	const messages = [];
	const env = {
		TOKEN_KEY,
		VAPID_PUBLIC_KEY: pub,
		VAPID_PRIVATE_KEY: priv,
		VAPID_SUBJECT: "mailto:test@example.org",
		DB: {
			prepare(query) {
				const stmt = sql.prepare(query);
				return {
					bind(...args) {
						return { run: async () => stmt.run(...args), all: async () => ({ results: stmt.all(...args) }), first: async () => stmt.get(...args) };
					}
				};
			}
		},
		REMINDERS: {
			async sendBatch(chunk) {
				assert.ok(chunk.length <= 100);
				messages.push(...chunk);
			}
		},
		SELF: { fetch: (url, init) => worker.fetch(new Request(url, init), env, {}) }
	};
	t.mock.method(console, "log", () => {});
	let calls = 0,
		fail = false;
	t.mock.method(globalThis, "fetch", async url => {
		calls++;
		if (url.startsWith("https://discord.com/")) return Response.json({ retry_after: 0 }, { status: 429 });
		if (url.startsWith("https://fcm.googleapis.com/")) return new Response(null, { status: 201 });
		const name = new URL(url).searchParams.get("wsfunction");
		switch (name) {
			case "core_calendar_get_action_events_by_timesort":
				if (fail) {
					fail = false;
					return new Response(null, { status: 503 });
				}
				return Response.json({ events: [] });
			case "core_enrol_get_users_courses":
				return Response.json([{ id: 1, visible: true, startdate: 1, fullname: "course" }]);
			case "mod_assign_get_assignments":
				return Response.json({ courses: [] });
			case "mod_quiz_get_quizzes_by_courses":
				return Response.json({ quizzes: withPush ? Array.from({ length: 6 }, (_, i) => ({ coursemodule: i + 10, course: 1, name: "test", timeopen: 1, timeclose: 0 })) : [] });
			default:
				throw new Error("unexpected request");
		}
	});
	const dispatch = () => worker.scheduled({ cron: "*/5 * * * *" }, env);
	const consume = async (body, attempts = 1) => {
		let retry = false;
		await worker.queue(
			{
				messages: [
					{
						body,
						attempts,
						retry() {
							retry = true;
						}
					}
				]
			},
			env
		);
		return retry;
	};
	return {
		sql,
		messages,
		dispatch,
		consume,
		calls: () => calls,
		fail: () => {
			fail = true;
		}
	};
}

test("505 accounts run in bounded queue invocations with no credentials and no duplicate checks", async t => {
	const f = await fixture(t, 505);
	await f.dispatch();
	assert.equal(f.messages.length, 101);
	for (const { body, delaySeconds } of f.messages) {
		assert.deepEqual(Object.keys(body).sort(), ["ids", "slot"]);
		assert.ok(delaySeconds < 120);
		const before = f.calls();
		assert.equal(await f.consume(body), false);
		assert.equal(f.calls() - before, 20);
	}
	assert.equal(f.sql.prepare("SELECT count(*) n FROM notify_settings WHERE checked_at>0 AND lease_until=0").get().n, 505);
	await f.consume(f.messages[0].body);
	assert.equal(f.calls(), 2020);
	f.sql.exec("UPDATE notify_settings SET checked_at=0");
	await f.consume(f.messages[0].body);
	assert.equal(f.calls(), 2035);
});

test("retry only unfinished accounts and recheck eligibility after dispatch", async t => {
	t.mock.method(console, "error", () => {});
	const f = await fixture(t, 5);
	await f.dispatch();
	const { body } = f.messages[0];
	f.sql.exec("UPDATE notify_settings SET enabled=0,new_activities=0 WHERE user_id=5");
	f.fail();
	assert.equal(await f.consume(body), true);
	assert.equal(f.calls(), 16);
	assert.equal(f.sql.prepare("SELECT count(*) n FROM notify_settings WHERE checked_at>0").get().n, 3);
	await f.consume(body, 2);
	assert.equal(f.calls(), 19);
	await f.consume({ ...body, slot: body.slot - 300000 });
	assert.equal(f.calls(), 19);
});

test("five accounts with push, Discord 429 retries and a backlog stay below 50 fetches", async t => {
	const f = await fixture(t, 5, true);
	await f.dispatch();
	const { body } = f.messages[0];
	await Promise.all([f.consume(body), f.consume(body)]);
	assert.equal(f.calls(), 45);
	assert.equal(f.sql.prepare("SELECT count(*) n FROM notify_settings WHERE json_array_length(activity_snapshot)=3").get().n, 5);
	f.sql.exec("UPDATE notify_settings SET checked_at=0");
	await f.consume(body);
	assert.equal(f.sql.prepare("SELECT count(*) n FROM notify_settings WHERE json_array_length(activity_snapshot)=6").get().n, 5);
});
