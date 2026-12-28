import assert from "node:assert/strict";
import test from "node:test";
import { avatarUrl, canUpdatePicture, profilePicture, updatePicture } from "../src/lib/moodle/avatar.ts";
import { setMoodleBaseUrl, setToken } from "../src/lib/moodle/client.ts";

const site = "https://school.example/moodle";

test("Moodle avatars use the signed-in school's file endpoint and preserve the picture revision", () => {
	setMoodleBaseUrl(site);
	setToken("session token");
	const path = "/pluginfile.php/42/user/icon/boost/f1?rev=77";
	const expected = site + "/webservice" + path + "&token=session+token";
	assert.equal(avatarUrl(site + path, 48), expected);
	assert.equal(avatarUrl(site + "/webservice" + path, 48), expected);
	assert.equal(avatarUrl("pluginfile.php?file=%2F42%2Fuser%2Ficon%2Ff1&amp;rev=77", 48), site + "/webservice/pluginfile.php?file=%2F42%2Fuser%2Ficon%2Ff1&rev=77&token=session+token");
	assert.equal(avatarUrl("https://cdn.example" + path, 48), "https://cdn.example" + path);
	assert.equal(avatarUrl("https://school.example/other" + path, 48), "https://school.example/other" + path);
});

test("missing pictures and Moodle defaults fall back, and Gravatar returns an error when absent", () => {
	for (const path of ["", undefined, "/theme/image.php/boost_union/core/123/u/f1", "/theme/image.php?theme=boost&image=u%2Ff2", "/pix/u/f1.png", "javascript:void(0)"]) {
		assert.equal(avatarUrl(path, 48), "");
	}
	assert.equal(avatarUrl("https://secure.gravatar.com/avatar/test?s=100&amp;d=mm", 32), "https://secure.gravatar.com/avatar/test?s=64&d=404");
	assert.equal(avatarUrl("https://notgravatar.com/avatar/foo?d=mm", 32), "https://notgravatar.com/avatar/foo?d=mm");
});

test("profile fallback only requests and returns the current user's photo URL", async t => {
	setMoodleBaseUrl(site);
	setToken("session token");
	t.mock.method(globalThis, "fetch", async (_input, init) => {
		const body = new URLSearchParams(init.body);
		assert.equal(body.get("wsfunction"), "core_user_get_users_by_field");
		assert.equal(body.get("field"), "id");
		assert.equal(body.get("values[0]"), "7");
		return Response.json([
			{ id: 8, profileimageurl: "someone-else" },
			{ id: 7, profileimageurl: "my-icon" }
		]);
	});
	assert.equal(await profilePicture(7, new AbortController().signal), "my-icon");
});

test("schools can disable mobile photo updates or file uploads", () => {
	const functions = [{ name: "core_user_update_picture" }];
	assert.equal(canUpdatePicture({ functions, uploadfiles: 1 }), true);
	assert.equal(canUpdatePicture({ functions, uploadfiles: 0 }), false);
	assert.equal(canUpdatePicture({ functions: [] }), false);
});

test("photo updates use a fresh draft for the token owner and reject failed or stale uploads", async t => {
	setMoodleBaseUrl(site);
	setToken("first");
	let itemid = 23;
	let success = true;
	let calls = 0;
	let switchAccount = false;
	let uploadTimesOut = false;
	const file = new File(["photo"], "profile.jpg", { type: "image/jpeg" });
	class Upload {
		upload = {};
		timeout = 0;
		ontimeout = () => {};
		status = 200;
		responseText = "";
		onload = () => {};
		open(method: string, url: string) {
			assert.equal(method, "POST");
			assert.equal(url, site + "/webservice/upload.php");
		}
		send(form: FormData) {
			assert.ok(this.timeout > 0);
			if (uploadTimesOut) return this.ontimeout();
			assert.equal(form.get("token"), "first");
			assert.equal(form.get("filearea"), "draft");
			assert.equal(form.get("itemid"), "0");
			assert.equal((form.get("file_0") as File).name, file.name);
			this.responseText = JSON.stringify([{ itemid }]);
			if (switchAccount) setToken("second");
			this.onload();
		}
	}
	const original = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
	Object.defineProperty(globalThis, "XMLHttpRequest", { configurable: true, value: Upload });
	t.after(() => {
		if (original) Object.defineProperty(globalThis, "XMLHttpRequest", original);
		else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
	});
	t.mock.method(globalThis, "fetch", async (_input, init) => {
		assert.ok(init.signal instanceof AbortSignal);
		const body = new URLSearchParams(init.body);
		assert.equal(body.get("wsfunction"), "core_user_update_picture");
		assert.equal(body.get("draftitemid"), "23");
		assert.equal(body.get("wstoken"), "first");
		assert.equal(body.has("userid"), false);
		assert.equal(body.has("delete"), false);
		calls++;
		return Response.json({ success, profileimageurl: "new-icon" });
	});
	uploadTimesOut = true;
	await assert.rejects(updatePicture(file), { code: "network" });
	assert.equal(calls, 0);
	uploadTimesOut = false;
	assert.equal(await updatePicture(file), "new-icon");
	success = false;
	await assert.rejects(updatePicture(file));
	itemid = 0;
	await assert.rejects(updatePicture(file));
	itemid = 23;
	switchAccount = true;
	await assert.rejects(updatePicture(file));
	assert.equal(calls, 2);
});
