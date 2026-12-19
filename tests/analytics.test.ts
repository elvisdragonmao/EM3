import assert from "node:assert/strict";
import test from "node:test";
import { actions, pages, createTracker } from "../src/analytics.ts";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("only route templates and known actions can reach analytics", () => {
	const hits: unknown[] = [];
	const tracker = createTracker(hit => hits.push(hit));
	tracker.trackAction("search_open");
	tracker.trackPageview("/app/courses/$courseId/assign/$cmid");
	tracker.trackAction("pdf_open");
	tracker.trackAction("PRIVATE" as never);
	for (const route of ["/sso?u=PRIVATE", "/app/courses/12345", "/login?next=PRIVATE", "unknown"]) {
		tracker.trackPageview(route);
		tracker.trackAction("file_download");
	}
	assert.deepEqual(hits, [
		{ path: "/assignment", title: "EM3 · assignment" },
		{ path: "/assignment", title: "EM3 · assignment", name: "pdf_open" }
	]);
});

test("a course tab counts once per change and resets on the next course", () => {
	const events: string[] = [];
	const tracker = createTracker(hit => events.push(hit.name ?? hit.path));
	tracker.trackPageview("/app/courses");
	tracker.trackAction("course_materials");
	tracker.trackPageview("/app/courses/$courseId");
	tracker.trackAction("course_materials");
	tracker.trackAction("file_download");
	tracker.trackAction("file_download");
	tracker.trackAction("course_materials");
	tracker.trackAction("course_grades");
	tracker.trackPageview("/app/courses/$courseId");
	tracker.trackAction("course_grades");
	assert.deepEqual(events, ["/courses", "/course", "course_materials", "file_download", "file_download", "course_grades", "/course", "course_grades"]);
});

test("all public and signed-in routes have safe, distinct page categories", () => {
	const router = readFileSync(new URL("../src/app/router.tsx", import.meta.url), "utf8");
	const [outside, inside] = router.split('id: "app"');
	const routes = (s: string) => [...s.matchAll(/path: "([^"]+)"/g)].map(m => m[1]);
	assert.deepEqual([...pages.keys()].sort(), [...routes(outside), ...routes(inside).map(path => "/app" + path)].sort());
	assert.equal(new Set(pages.values()).size, pages.size);
	for (const page of pages.values()) assert.match(page, /^[a-z-]+$/);
});

test("the sandbox queues hits, rejects foreign messages and forwards every event without raw navigation data", () => {
	const origin = "https://example.org";
	const parent = {};
	let receive: (e: unknown) => void;
	let loaded: () => void;
	const window = {
		parent,
		addEventListener: (_: string, handler: typeof receive) => {
			receive = handler;
		}
	};
	const document = {
		head: { append() {} },
		createElement: () => ({
			dataset: {},
			addEventListener: (_: string, fn: () => void) => {
				loaded = fn;
			}
		})
	};
	const code = readFileSync(new URL("../public/_analytics/bootstrap.js", import.meta.url), "utf8");
	runInNewContext(code, { window, document, location: new URL(origin + "/_analytics/"), URL });
	const send = (data: unknown) => receive({ source: parent, origin, data });
	send({ websiteId: "test", scriptUrl: "https://analytics.example.org/script.js" });
	const tracker = createTracker(send);
	tracker.trackPageview("/app/courses/$courseId");
	const hits: Record<string, string>[] = [];
	Object.assign(window, { umami: { track: (cb: (p: object) => Record<string, string>) => hits.push(cb({ url: "PRIVATE", referrer: "PRIVATE", title: "PRIVATE" })) } });
	loaded!();
	for (const name of actions) tracker.trackAction(name);
	const data = { path: "/login", title: "EM3 · login" };
	receive!({ source: {}, origin, data });
	receive!({ source: parent, origin: "https://other.example", data });
	send({ ...data, path: "/login?next=PRIVATE" });
	send({ ...data, title: "PRIVATE" });
	send({ ...data, name: "event/PRIVATE" });
	assert.equal(hits.length, actions.length + 1);
	assert.equal(actions.length, new Set(actions).size);
	assert.deepEqual(
		hits.slice(1).map(h => h.name),
		[...actions]
	);
	for (const hit of hits) {
		assert.equal(hit.url, origin + "/course");
		assert.equal(hit.title, "EM3 · course");
		assert.equal(hit.referrer, "");
	}
});
