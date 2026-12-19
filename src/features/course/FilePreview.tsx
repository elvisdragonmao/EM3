import { trackAction } from "@/analytics";
import { tc } from "@/i18n/common";
import { downloadUrl, saveBlob } from "@/lib/download";
import { fileUrl, humanSize } from "@/lib/moodle/files";
import { serveFile } from "@/lib/servedFile";
import { ArrowSquareOutIcon, DownloadSimpleIcon, ExportIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { create } from "zustand";
import { FileIcon } from "./FileIcon";
import type { MaterialFile } from "./materials";
import { t as tr } from "./messages";

interface PreviewState {
	file: MaterialFile | null;
	open: (f: MaterialFile) => void;
	close: () => void;
}

export const usePreview = create<PreviewState>(set => ({
	file: null,
	open: file => set({ file }),
	close: () => set({ file: null })
}));

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * Opens a file the fastest sensible way: inline preview for PDFs, images and
 * media on desktop; the native viewer in a new tab on phones; download otherwise.
 */
export function openFile(f: MaterialFile) {
	const inline = ["pdf", "png", "jpg", "jpeg", "gif", "webp", "mp4", "webm", "mov", "m4v", "mp3", "m4a", "wav"].includes(f.ext);
	trackAction(!inline ? "file_download" : f.ext === "pdf" ? "pdf_open" : "media_open");
	if (!inline) {
		downloadUrl(fileUrl(f.url, { download: true }));
		return;
	}
	if (f.ext !== "pdf" && isTouch()) {
		window.open(fileUrl(f.url), "_blank", "noopener");
		return;
	}
	usePreview.getState().open(f);
}

export function FilePreviewHost() {
	const { file, close } = usePreview();
	const closeBtn = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLElement>(null);
	const id = useId();
	const open = !!file;
	const src = file ? fileUrl(file.url) : null;
	const isPdf = file?.ext === "pdf";
	const { file: pdfFile, ...pdf } = usePdf(isPdf ? src : null, file?.name ?? "");
	const [failedShareUrl, setFailedShareUrl] = useState<string>();
	const shareFailed = !!pdf.url && failedShareUrl === pdf.url;
	const canSharePdf = !!pdfFile && typeof navigator.share === "function" && navigator.canShare?.({ files: [pdfFile] });
	useEffect(() => {
		if (!open) return;
		// Behave like a modal: the page behind becomes inert, focus moves in and returns on close.
		const previous = document.activeElement as HTMLElement | null;
		const app = document.getElementById("app");
		app?.setAttribute("inert", "");
		requestAnimationFrame(() => closeBtn.current?.focus());
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") close();
			// Keep Tab inside the panel instead of escaping to the browser chrome.
			if (e.key !== "Tab" || !panel.current) return;
			const items = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), iframe, video, audio, [tabindex]:not([tabindex='-1'])")];
			if (!items.length) return;
			const first = items[0];
			const last = items[items.length - 1];
			if (e.shiftKey && document.activeElement === first) {
				e.preventDefault();
				last.focus();
			} else if (!e.shiftKey && document.activeElement === last) {
				e.preventDefault();
				first.focus();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			app?.removeAttribute("inert");
			previous?.focus({ preventScroll: true });
		};
	}, [open, close]);

	async function sharePdf(pdfFile: File, url: string) {
		setFailedShareUrl(undefined);
		try {
			// The bytes are already loaded, so share runs in the button's user gesture.
			await navigator.share({ files: [pdfFile] });
			trackAction("pdf_share");
		} catch (error) {
			if (!(error instanceof DOMException && error.name === "AbortError")) {
				trackAction("pdf_share_error");
				setFailedShareUrl(url);
			}
		}
	}

	return (
		<AnimatePresence>
			{file && (
				<motion.div data-overlay className="fixed inset-0 z-50 flex justify-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
					<div aria-hidden className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={close} />
					<motion.aside
						ref={panel}
						role="dialog"
						aria-modal="true"
						aria-labelledby={`${id}-name`}
						aria-describedby={`${id}-size`}
						initial={{ x: "100%" }}
						animate={{ x: 0 }}
						exit={{ x: "100%" }}
						transition={{ type: "spring", stiffness: 320, damping: 36 }}
						className="relative flex h-full w-full max-w-5xl flex-col bg-base-100 shadow-2xl"
					>
						<header className="flex items-center gap-3 border-b hairline px-4 py-3">
							<FileIcon ext={file.ext} />
							<div className="min-w-0 grow">
								<h2 id={`${id}-name`} className="truncate text-sm font-medium" title={file.name}>
									{file.name}
								</h2>
								<p id={`${id}-size`} className="text-xs text-base-content/65">
									{humanSize(file.size)}
								</p>
							</div>
							{pdfFile && pdf.url && canSharePdf && (
								<button type="button" className="btn btn-primary btn-soft btn-sm" onClick={() => void sharePdf(pdfFile, pdf.url!)}>
									<ExportIcon size={16} />
									{tr("sharePdf")}
								</button>
							)}
							{(!isPdf || pdf.url) && (
								<a className="btn btn-ghost btn-sm" href={isPdf ? pdf.url! : src!} target="_blank" rel="noreferrer">
									<ArrowSquareOutIcon size={16} />
									<span className="sr-only sm:not-sr-only">{tr("newTab")}</span>
									<span className="sr-only">{tc("openInNewTab")}</span>
								</a>
							)}
							{isPdf && !pdf.error ? (
								<button
									type="button"
									className="btn btn-ghost btn-sm"
									disabled={!pdfFile}
									onClick={() => {
										if (pdfFile) {
											trackAction("file_download");
											saveBlob(pdfFile, pdfFile.name);
										}
									}}
								>
									<DownloadSimpleIcon size={16} />
									<span className="sr-only sm:not-sr-only">{tc("download")}</span>
								</button>
							) : (
								<a className="btn btn-ghost btn-sm" href={fileUrl(file.url, { download: true })} onClick={() => trackAction("file_download")} download={file.name} target="_blank" rel="noreferrer">
									<DownloadSimpleIcon size={16} />
									<span className="sr-only sm:not-sr-only">{tc("download")}</span>
									<span className="sr-only">{tc("openInNewTab")}</span>
								</a>
							)}
							<button type="button" ref={closeBtn} className="btn btn-ghost btn-sm btn-square" onClick={close} aria-label={tr("closePreview")} title={tr("closePreview")}>
								<XIcon size={18} />
							</button>
						</header>
						<p role="status" className={shareFailed ? "border-b hairline px-4 py-2 text-sm text-base-content/65" : "sr-only"}>
							{shareFailed && tr("sharePdfFailed")}
						</p>
						<div className="min-h-0 grow bg-base-200">{isPdf ? <PdfFrame {...pdf} name={file.name} download={fileUrl(file.url, { download: true })} /> : <PreviewBody file={file} />}</div>
					</motion.aside>
				</motion.div>
			)}
		</AnimatePresence>
	);
}

function PreviewBody({ file }: { file: MaterialFile }) {
	const src = fileUrl(file.url);
	// No autoplay: media starts only when the user presses play (WCAG 1.4.2).
	if (["mp4", "webm", "mov", "m4v"].includes(file.ext)) return <video src={src} controls aria-label={file.name} className="size-full bg-black object-contain" />;
	if (["mp3", "m4a", "wav"].includes(file.ext))
		return (
			<div className="grid size-full place-items-center">
				<audio src={src} controls aria-label={file.name} />
			</div>
		);
	return (
		<div className="grid size-full place-items-center overflow-auto p-4">
			<img src={src} alt={file.name} className="max-h-full max-w-full rounded-lg object-contain" />
		</div>
	);
}

/**
 * E3 serves files with `Content-Security-Policy: default-src 'none'`, which some
 * browsers apply to their PDF viewer inside frames. Loading the bytes and serving
 * them from EM3's origin sidesteps that and keeps the browser's own viewer. The
 * service worker serves them at a path ending in the file name, because the viewer
 * names a saved copy after the URL; a blob: URL, the fallback, saves as a UUID.
 */
function usePdf(src: string | null, name: string) {
	const [state, setState] = useState<{ src: string; file?: File; url?: string; progress?: number; error?: boolean }>();

	const current = state?.src === src ? state : undefined;

	useEffect(() => {
		if (!src) return;
		let url: string | null = null;
		const ctrl = new AbortController();
		(async () => {
			const res = await fetch(src, { signal: ctrl.signal });
			const total = Number(res.headers.get("content-length")) || 0;
			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
			const reader = res.body.getReader();
			const chunks: BlobPart[] = [];
			let got = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				chunks.push(value);
				got += value.length;
				if (total) setState({ src, progress: got / total });
			}
			const file = new File(chunks, name, { type: "application/pdf" });
			if (!(await file.slice(0, 1024).text()).includes("%PDF-")) throw new Error("Invalid PDF");
			const served = await serveFile(file, file.name);
			if (ctrl.signal.aborted) return;
			trackAction("pdf_loaded");
			if (served) return setState({ src, file, url: served });
			url = URL.createObjectURL(file);
			setState({ src, file, url });
		})().catch(() => {
			if (!ctrl.signal.aborted) {
				trackAction("pdf_load_error");
				setState({ src, error: true });
			}
		});
		return () => {
			ctrl.abort();
			if (url) {
				const previous = url;
				// A new tab or download may still be opening this URL.
				setTimeout(() => URL.revokeObjectURL(previous), 10_000);
			}
			setState(undefined);
		};
	}, [src, name]);

	return { file: current?.file, url: current?.url, progress: current?.progress ?? 0, error: current?.error ?? false };
}

function PdfFrame({ url, progress, error, name, download }: Omit<ReturnType<typeof usePdf>, "file"> & { name: string; download: string }) {
	if (error)
		return (
			<div className="grid size-full place-items-center p-6 text-center text-sm text-base-content/65">
				<p role="alert">
					{tr(
						"previewFailed",
						<a className="link" href={download} onClick={() => trackAction("file_download")} download={name} target="_blank" rel="noreferrer">
							{tc("download")}
							<span className="sr-only">{tc("openInNewTab")}</span>
						</a>
					)}
				</p>
			</div>
		);
	if (!url)
		return (
			<div className="grid size-full place-items-center">
				<div className="w-56 text-center">
					<progress className="progress w-full" value={progress * 100 || undefined} max={100} aria-label={tr("loadingFile")} />
					<p className="mt-2 text-xs text-base-content/65">{tr("loadingPct", progress ? `${Math.round(progress * 100)}%` : "")}</p>
				</div>
			</div>
		);
	return <iframe title={tr("previewOf", name)} src={url} className="size-full" />;
}
