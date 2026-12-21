import { useServer } from "@/features/server/store";
import { api } from "@/lib/server/api";
import { CopyIcon, KeyIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { t } from "./messages";

interface McpTokenItem {
	id: number;
	name: string;
	tokenPrefix: string;
	canSubmit: boolean;
	lastUsedAt: number | null;
	expiresAt: number;
	createdAt: number;
}

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const formatDate = (ms: number) => new Date(ms).toLocaleDateString();

export function McpSettings() {
	const account = useServer(s => s.account);
	const queryKey = ["server", account?.site, account?.userid, "mcp-tokens"] as const;
	const qc = useQueryClient();

	const nameId = useId();
	const nameErrId = useId();
	const [name, setName] = useState("");
	const [canSubmit, setCanSubmit] = useState(false);
	const [nameError, setNameError] = useState<string | null>(null);
	const [createdToken, setCreatedToken] = useState<string | null>(null);
	const [createdId, setCreatedId] = useState<number | null>(null);
	const [statusMsg, setStatusMsg] = useState("");

	const tokens = useQuery({
		queryKey,
		queryFn: () => api<{ tokens: McpTokenItem[] }>("mcp/tokens"),
		staleTime: 30_000
	});

	const create = useMutation({
		mutationFn: (input: { name: string; canSubmit: boolean }) => api<{ token: string; record: McpTokenItem }>("mcp/tokens", { method: "POST", body: input }),
		onSuccess: data => {
			setCreatedToken(data.token);
			setCreatedId(data.record.id);
			setName("");
			setNameError(null);
			setStatusMsg("");
			void qc.invalidateQueries({ queryKey });
		},
		onError: err => setStatusMsg(t("mcpActionFailed", reason(err)))
	});

	const revoke = useMutation({
		mutationFn: (id: number) => api<{ ok: boolean }>(`mcp/tokens/${id}`, { method: "DELETE" }),
		onSuccess: (_data, id) => {
			if (createdId === id) {
				setCreatedToken(null);
				setCreatedId(null);
			}
			setStatusMsg(t("mcpRevoked"));
			void qc.invalidateQueries({ queryKey });
		},
		onError: err => setStatusMsg(t("mcpActionFailed", reason(err)))
	});

	function handleSubmit(e: FormEvent) {
		e.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) {
			setNameError(t("mcpNameRequired"));
			return;
		}
		setNameError(null);
		create.mutate({ name: trimmed, canSubmit });
	}

	async function copyText(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			setStatusMsg(t("mcpCopied"));
		} catch {
			setStatusMsg(t("mcpCopyFailed"));
		}
	}

	const origin = typeof window !== "undefined" ? window.location.origin : "https://e3.emtech.cc";
	const claudeCmd = createdToken ? `claude mcp add --transport http em3 ${origin}/api/mcp --header "Authorization: Bearer ${createdToken}"` : "";

	return (
		<div className="space-y-6">
			<form onSubmit={handleSubmit} className="max-w-md space-y-4">
				<fieldset className="fieldset">
					<legend className="fieldset-legend">
						<label htmlFor={nameId}>{t("mcpTokenName")}</label>
					</legend>
					<input
						id={nameId}
						type="text"
						maxLength={64}
						className={`input w-full ${nameError ? "input-error" : ""}`}
						placeholder={t("mcpTokenNamePlaceholder")}
						value={name}
						aria-invalid={!!nameError}
						aria-describedby={nameError ? nameErrId : undefined}
						onChange={e => {
							setName(e.target.value);
							if (nameError) setNameError(null);
						}}
					/>
					{nameError && (
						<p id={nameErrId} role="alert" className="text-xs text-error">
							{nameError}
						</p>
					)}
				</fieldset>

				<fieldset className="fieldset">
					<legend className="fieldset-legend">{t("mcpScope")}</legend>
					<div className="space-y-2">
						<label className="flex cursor-pointer items-center gap-2 text-sm">
							<input type="radio" name="mcp-scope" className="radio radio-sm" checked={!canSubmit} onChange={() => setCanSubmit(false)} />
							<span>{t("mcpScopeRead")}</span>
						</label>
						<label className="flex cursor-pointer items-center gap-2 text-sm">
							<input type="radio" name="mcp-scope" className="radio radio-sm" checked={canSubmit} onChange={() => setCanSubmit(true)} />
							<span>{t("mcpScopeSubmit")}</span>
						</label>
					</div>
				</fieldset>

				<button type="submit" className="btn btn-sm btn-primary" disabled={create.isPending}>
					<PlusIcon size={16} />
					{create.isPending ? t("mcpCreating") : t("mcpCreate")}
				</button>
			</form>

			{createdToken && (
				<div className="card-quiet space-y-3 border border-warning/40 p-4">
					<p className="text-sm font-semibold">{t("mcpCreatedTitle")}</p>
					<div className="flex flex-wrap items-center gap-2">
						<code className="min-w-0 flex-1 overflow-x-auto rounded bg-base-200 px-2 py-1 text-xs">{createdToken}</code>
						<button type="button" className="btn btn-xs" onClick={() => void copyText(createdToken)}>
							<CopyIcon size={14} />
							{t("mcpCopyToken")}
						</button>
					</div>
					<div>
						<p className="mb-1 text-xs font-medium text-base-content/65">{t("mcpClaudeCmd")}</p>
						<div className="flex flex-wrap items-center gap-2">
							<code className="min-w-0 flex-1 overflow-x-auto rounded bg-base-200 px-2 py-1 text-xs">{claudeCmd}</code>
							<button type="button" className="btn btn-xs" onClick={() => void copyText(claudeCmd)}>
								<CopyIcon size={14} />
								{t("mcpCopyCmd")}
							</button>
						</div>
					</div>
					<p className="text-xs text-base-content/65">{t("mcpCreatedWarning")}</p>
				</div>
			)}

			<p role="status" className="min-h-5 text-sm text-base-content/70">
				{statusMsg}
			</p>

			{tokens.error && (
				<p role="alert" className="text-sm text-error">
					{t("mcpLoadFailed", reason(tokens.error))}
				</p>
			)}
			{tokens.isPending && <span className="loading loading-sm loading-dots" aria-hidden />}

			{tokens.data &&
				(tokens.data.tokens.length === 0 ? (
					<p className="text-sm text-base-content/65">{t("mcpListEmpty")}</p>
				) : (
					<ul className="divide-y divide-base-content/10 rounded-box border hairline">
						{tokens.data.tokens.map(item => {
							const expired = item.expiresAt <= Date.now();
							return (
								<li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
									<div className="min-w-0 space-y-0.5">
										<div className="flex flex-wrap items-center gap-2">
											<KeyIcon size={15} className="shrink-0 text-base-content/65" />
											<span className="font-medium text-sm">{item.name}</span>
											<code className="text-xs text-base-content/65">em3_mcp_{item.tokenPrefix}…</code>
											<span className="badge badge-xs badge-outline">{item.canSubmit ? t("mcpBadgeSubmit") : t("mcpBadgeRead")}</span>
											{expired && <span className="badge badge-xs badge-error badge-outline">{t("mcpExpired")}</span>}
										</div>
										<p className="text-xs text-base-content/65">
											{t("mcpExpires", formatDate(item.expiresAt))} · {item.lastUsedAt ? t("mcpLastUsed", formatDate(item.lastUsedAt)) : t("mcpNeverUsed")}
										</p>
									</div>
									<button
										type="button"
										className="btn btn-xs btn-ghost text-error"
										aria-label={t("mcpRevokeAria", item.name)}
										disabled={revoke.isPending}
										onClick={() => {
											if (window.confirm(t("mcpRevokeConfirm", item.name))) revoke.mutate(item.id);
										}}
									>
										<TrashIcon size={14} />
										{t("mcpRevoke")}
									</button>
								</li>
							);
						})}
					</ul>
				))}
		</div>
	);
}
