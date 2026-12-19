import { trackAction } from "./analytics";
import { idbPersister, queryClient } from "@/app/queryClient";
import { router } from "@/app/router";
import { I18nRoot } from "@/app/I18nRoot";
import { ThemeSync } from "@/app/ThemeSync";
import { useSession } from "@/features/auth/session";
import { setAuthLostHandler } from "@/lib/moodle/client";
import "@/shared/pwa/install";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

// Count at most one failure of each kind per load. Never send errors, stacks or URLs.
if (import.meta.env.PROD) {
	window.addEventListener("error", () => trackAction("client_error"), { once: true });
	window.addEventListener("unhandledrejection", () => trackAction("unhandled_rejection"), { once: true });
}
setAuthLostHandler(() => {
	trackAction("session_lost");
	useSession.getState().signOut();
	queryClient.clear();
	void idbPersister.removeClient();
	void router.navigate({ to: "/login" });
});

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<PersistQueryClientProvider client={queryClient} persistOptions={{ persister: idbPersister, maxAge: 7 * 24 * 60 * 60_000, buster: "em3-1" }}>
			<ThemeSync />
			<I18nRoot>
				<RouterProvider router={router} />
			</I18nRoot>
		</PersistQueryClientProvider>
	</StrictMode>
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
	window.addEventListener("load", () => void navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
