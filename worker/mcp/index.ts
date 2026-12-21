import type { Env } from "../env";
import { json } from "../http";
import { authenticateMcp } from "./auth";
import { callMcpTool, InvalidParamsError, TOOL_DEFINITIONS } from "./tools";

const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
const DEFAULT_PROTOCOL = SUPPORTED_PROTOCOLS[0];

type JsonRpcId = string | number | null;

interface JsonRpcRequest {
	jsonrpc: "2.0";
	id?: JsonRpcId;
	method: string;
	params?: unknown;
}

const rpcResult = (id: JsonRpcId, result: unknown, status = 200) => json({ jsonrpc: "2.0", id, result }, status);

const rpcError = (id: JsonRpcId, code: number, message: string, status = 200) => json({ jsonrpc: "2.0", id, error: { code, message } }, status);

const toolErrorResult = (message: string) => ({
	content: [{ type: "text", text: message }],
	isError: true
});

function requestOrigin(req: Request, url: URL): string {
	const rawHost = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
	if (!rawHost || /[\s/\\@]/.test(rawHost)) return url.origin;
	const rawProto = (req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).split(",")[0].trim().toLowerCase();
	const proto = rawProto === "https" || rawProto === "http" ? rawProto : url.protocol.replace(":", "");
	return `${proto}://${rawHost}`;
}

export async function handleMcp(req: Request, env: Env, exec: ExecutionContext, url: URL): Promise<Response> {
	if (req.method !== "POST") {
		return json({ error: "Method Not Allowed" }, 405, { allow: "POST" });
	}

	const auth = await authenticateMcp(req, env, p => exec.waitUntil(p));
	if (!auth) {
		return json(
			{ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } },
			401,
			{ "www-authenticate": 'Bearer realm="em3-mcp"' }
		);
	}

	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return rpcError(null, -32700, "Parse error", 400);
	}

	if (Array.isArray(body)) {
		return rpcError(null, -32600, "Batch requests are not supported", 400);
	}
	if (typeof body !== "object" || body === null) {
		return rpcError(null, -32600, "Invalid Request", 400);
	}

	const msg = body as Partial<JsonRpcRequest> & { result?: unknown; error?: unknown };
	const hasId = "id" in msg && msg.id !== undefined;
	const id: JsonRpcId = hasId ? (msg.id as JsonRpcId) : null;

	// Accept client JSON-RPC responses with 202 Accepted per Streamable HTTP spec.
	if (msg.jsonrpc === "2.0" && msg.method === undefined && hasId && ("result" in msg || "error" in msg)) {
		return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
	}

	if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
		return rpcError(id, -32600, "Invalid Request", 400);
	}
	if (hasId && (id === null || (typeof id !== "string" && typeof id !== "number"))) {
		return rpcError(null, -32600, "Invalid Request", 400);
	}

	// JSON-RPC notifications have no id and receive 202 Accepted with an empty body.
	if (!hasId) {
		return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
	}

	switch (msg.method) {
		case "initialize": {
			const clientVersion = typeof msg.params === "object" && msg.params !== null ? (msg.params as { protocolVersion?: unknown }).protocolVersion : undefined;
			const protocolVersion =
				typeof clientVersion === "string" && (SUPPORTED_PROTOCOLS as readonly string[]).includes(clientVersion) ? clientVersion : DEFAULT_PROTOCOL;
			return rpcResult(id, {
				protocolVersion,
				capabilities: { tools: { listChanged: false } },
				serverInfo: { name: "em3-mcp", version: "0.5.3" }
			});
		}

		case "ping":
			return rpcResult(id, {});

		case "tools/list":
			return rpcResult(id, { tools: TOOL_DEFINITIONS });

		case "tools/call": {
			if (typeof msg.params !== "object" || msg.params === null || Array.isArray(msg.params)) {
				return rpcError(id, -32602, "Invalid params");
			}
			const { name, arguments: toolArgs } = msg.params as { name?: unknown; arguments?: unknown };
			if (typeof name !== "string" || !TOOL_DEFINITIONS.some(t => t.name === name)) {
				return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
			}
			if (!auth.user.token_ok) {
				return rpcResult(id, toolErrorResult("EM3 Moodle token has expired or been revoked. Please sign in to EM3 again."));
			}
			try {
				const result = await callMcpTool({ env, user: auth.user, tokenId: auth.tokenId, origin: requestOrigin(req, url) }, name, toolArgs);
				return rpcResult(id, {
					content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
				});
			} catch (err) {
				if (err instanceof InvalidParamsError) {
					return rpcError(id, -32602, err.message);
				}
				return rpcResult(id, toolErrorResult(err instanceof Error ? err.message : "Tool execution failed"));
			}
		}

		default:
			return rpcError(id, -32601, `Method not found: ${msg.method}`);
	}
}
