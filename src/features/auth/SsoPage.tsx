import { trackAction } from "@/analytics";
import { clearSso, finishSso } from "@/lib/moodle/sso";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useDocumentTitle } from "@/shared/hooks/useDocumentTitle";
import { useEffect, useRef, useState } from "react";
import { t } from "./messages";
import { useSession } from "./session";

/** Landing page of the `web+emthree:` protocol handler: turns the link from Moodle into a session. */
export function SsoPage() {
	const { u } = useSearch({ from: "/sso" });
	const signInWithToken = useSession(s => s.signInWithToken);
	const navigate = useNavigate();
	const [error, setError] = useState<string | null>(u ? null : t("ssoNoLink"));
	const started = useRef(false);
	useDocumentTitle(t("docTitle"));

	useEffect(() => {
		if (!u || started.current) return;
		started.current = true;
		(async () => {
			const { baseUrl, token, remember, next } = finishSso(u);
			await signInWithToken(baseUrl, token, remember);
			trackAction("sso_success");
			clearSso();
			const target = next?.replace(/^#/, "");
			await navigate({ to: target && target !== "/login" ? target : "/", replace: true });
		})().catch(err => {
			trackAction("sso_error");
			setError(err instanceof Error ? err.message : t("signInFailed"));
			// The link carries a token; keep it out of the address bar and history. The login page's paste box can retry.
			void navigate({ to: "/sso", search: {}, replace: true });
		});
	}, [u, signInWithToken, navigate]);

	return (
		<main className="grid min-h-dvh place-items-center bg-base-200 px-4">
			<h1 className="sr-only">{t("docTitle")}</h1>
			{error ? (
				<div className="text-center">
					<p role="alert" className="text-error">
						{error}
					</p>
					<Link to="/login" className="btn btn-neutral mt-4">
						{t("backToLogin")}
					</Link>
				</div>
			) : (
				<p role="status">
					<span aria-hidden className="loading loading-spinner loading-lg" />
					<span className="sr-only">{t("ssoSigningIn")}</span>
				</p>
			)}
		</main>
	);
}
