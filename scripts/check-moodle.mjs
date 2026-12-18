// Local: node scripts/check-moodle.mjs (Node 22.18+)
// Remote preview from the repo root, isolated from production bindings and secrets:
//   preview=$(mktemp -d)
//   cp scripts/check-moodle.mjs "$preview/"
//   echo '{"name":"em3-moodle-check","main":"check-moodle.mjs","compatibility_date":"2026-10-01"}' > "$preview/wrangler.json"
//   pnpm exec wrangler dev --remote --config "$preview/wrangler.json" --port 18794
// In another terminal, run curl http://localhost:18794/check then stop Wrangler.
// A missing-token error proves reachability only. Never pass a real token.
const hosts = ["ecourse2.ccu.edu.tw", "e3p.nycu.edu.tw"];

async function check(host) {
	const start = Date.now();
	const wsfunction = "core_webservice_get_site_info";
	try {
		const response = await fetch(`https://${host}/webservice/rest/server.php?wsfunction=${wsfunction}`, {
			method: "POST",
			body: new URLSearchParams({ wsfunction, moodlewsrestformat: "json" }),
			redirect: "manual",
			signal: AbortSignal.timeout(35000)
		});
		const data = await response.json().catch(() => null);
		return {
			host,
			ms: Date.now() - start,
			status: response.status,
			moodleError: data?.errorcode ?? null,
			reachable: response.ok && ["missingparam", "invalidtoken"].includes(data?.errorcode)
		};
	} catch (error) {
		return { host, ms: Date.now() - start, error: error.cause?.code ?? error.name, reachable: false };
	}
}

async function run(location) {
	return { location, time: new Date().toISOString(), results: await Promise.all(hosts.map(check)) };
}

export default {
	async fetch(request) {
		if (request.method !== "GET" || new URL(request.url).pathname !== "/check") return new Response(null, { status: 404 });
		const report = await run(request.cf?.colo ?? "preview");
		return Response.json(report, { headers: { "Cache-Control": "no-store" } });
	}
};

if (import.meta.main) {
	const report = await run("local");
	console.log(JSON.stringify(report, null, 2));
	if (!report.results.every(result => result.reachable)) process.exitCode = 1;
}
