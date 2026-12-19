import { trackAction } from "@/analytics";
import { useCourseIndex, useSiteInfo } from "@/features/courses/api";
import { useTimetable } from "@/features/timetable/schedule";
import { CourseGlyph, courseText, resolveLook } from "@/features/courses/look";
import { usePrefs } from "@/features/preferences/store";
import { classMoment, useNow } from "@/features/timetable/now";
import { CommandPalette, useCommandPalette } from "@/shared/ui/CommandPalette";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { focusSearch, isApple, MOD_LABEL, moveListFocus, useHotkeys } from "@/shared/keyboard/hotkeys";
import { ShortcutsDialog } from "@/shared/keyboard/ShortcutsDialog";
import { CalendarDotsIcon, EnvelopeSimpleIcon, KeyboardIcon, MagnifyingGlassIcon, SparkleIcon, TableIcon } from "@phosphor-icons/react";
import { mailSupported, useMailUnread } from "@/features/mail/api";
import { motion, MotionConfig } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "./messages";
import { NAV, visibleNav } from "./nav";
import { ModeDialog } from "@/features/server/ModeDialog";
import { WhatsNewDialog } from "@/features/updates/WhatsNewDialog";
import { t as tu } from "@/features/updates/messages";
import { CURRENT_VERSION } from "@/features/updates/releases";
import { useServerLink } from "@/features/server/useServerLink";
import { Logo } from "@/shared/ui/Logo";
import { Avatar } from "@/shared/ui/Avatar";
import { FilePreviewHost } from "@/features/course/FilePreview";
import { MaterialDownloads } from "@/features/course/MaterialDownloads";
import { LeaveToE3Host } from "@/shared/ui/LeaveToE3";

const DOCK = ["/", "/tasks", "/courses", "/announcements", "/settings"] as const;

export function AppShell() {
	const motionPref = usePrefs(s => s.motion);
	const palette = useCommandPalette();
	const [helpOpen, setHelpOpen] = useState(false);
	useEffect(() => {
		if (helpOpen) trackAction("shortcuts_open");
	}, [helpOpen]);
	const location = useLocation();
	const navigate = useNavigate();
	const main = useRef<HTMLElement>(null);
	const shownPath = useRef(location.pathname);

	// After every navigation, put keyboard focus at the top of the new page. The
	// first page keeps focus at the document start so Tab reaches the skip link.
	useEffect(() => {
		if (shownPath.current === location.pathname) return;
		shownPath.current = location.pathname;
		main.current?.focus({ preventScroll: true });
	}, [location.pathname]);

	useServerLink();

	// Mail handles j/k itself to open messages instead of only moving focus.
	const wide = location.pathname === "/mail";
	useHotkeys([
		{ keys: "mod+k", run: palette.toggle, inInput: true },
		{ keys: "/", run: palette.open },
		{ keys: ["mod+/", "?"], run: () => setHelpOpen(o => !o), inInput: true },
		...visibleNav().map((n, i) => ({ keys: String(i + 1), run: () => navigate({ to: n.to }) })),
		...(wide
			? []
			: [
					{ keys: "j", run: () => moveListFocus(1) },
					{ keys: "k", run: () => moveListFocus(-1) }
				]),
		{ keys: "f", run: focusSearch },
		...(wide ? [] : [{ keys: "escape", run: (e: KeyboardEvent) => (e.target as HTMLElement).blur(), inInput: true }])
	]);

	return (
		<MotionConfig reducedMotion={motionPref === "reduced" ? "always" : "user"} transition={{ type: "spring", stiffness: 380, damping: 34, mass: 0.8 }}>
			<a href="#main" onClick={e => (e.preventDefault(), main.current?.focus())} className="btn btn-sm fixed top-2 left-2 z-[60] -translate-y-20 focus:translate-y-0">
				{t("skipToMain")}
			</a>
			<div id="app" className="min-h-dvh lg:grid lg:grid-cols-[17rem_1fr]">
				<Sidebar onSearch={palette.open} onHelp={() => setHelpOpen(true)} />
				<div className="min-w-0">
					<MobileTopBar onSearch={palette.open} />
					<motion.main
						ref={main}
						id="main"
						tabIndex={-1}
						key={location.pathname}
						initial={{ opacity: 0, y: 10 }}
						animate={{ opacity: 1, y: 0 }}
						className={`mx-auto w-full px-4 pt-4 pb-28 outline-none sm:px-6 lg:pt-10 ${wide ? "max-w-[112rem] lg:px-6 lg:pb-6 2xl:px-10" : "max-w-6xl lg:px-10 lg:pb-16"}`}
					>
						<Outlet />
					</motion.main>
				</div>
				<MobileDock />
			</div>
			<CommandPalette {...palette} />
			<ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
			<MaterialDownloads />
			<FilePreviewHost />
			<LeaveToE3Host />
			<ModeDialog />
			<WhatsNewDialog />
		</MotionConfig>
	);
}

function NavLink({ to, children, layoutGroup, hint, badge }: { to: string; children: ReactNode; layoutGroup: string; hint?: string; badge?: number }) {
	const { pathname } = useLocation();
	const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
	return (
		<Link
			to={to}
			aria-current={active ? "page" : undefined}
			className={`relative flex items-center gap-3 rounded-xl px-3 py-2 text-[0.94rem] transition-colors ${active ? "font-medium text-base-content" : "text-base-content/65 hover:text-base-content"}`}
		>
			{active && <motion.span layoutId={layoutGroup} className="absolute inset-0 -z-0 rounded-xl bg-base-content/[0.07]" />}
			<span className="relative z-10 flex items-center gap-3">{children}</span>
			{!!badge && <span className="badge badge-sm badge-primary relative z-10 ml-auto">{badge}</span>}
			{hint && <kbd className={`kbd kbd-xs relative z-10 border-0 bg-transparent text-base-content/65 ${badge ? "" : "ml-auto"}`}>{hint}</kbd>}
		</Link>
	);
}

function Sidebar({ onSearch, onHelp }: { onSearch: () => void; onHelp: () => void }) {
	const { data: mailUnread } = useMailUnread();
	const { currentCourses, current } = useCourseIndex();
	const prefs = usePrefs(s => s.courses);
	const timetable = useTimetable();
	const now = useNow();
	const moment = classMoment(timetable, now);
	const { data: me } = useSiteInfo();
	const { pathname } = useLocation();

	const visible = currentCourses
		.map(c => ({ c, look: resolveLook(c, prefs[c.id]) }))
		.filter(x => !x.look.hidden)
		.sort((a, b) => Number(b.look.pinned) - Number(a.look.pinned));

	return (
		<aside aria-label={t("sidebar")} className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto border-r hairline bg-base-100/60 px-4 py-6 backdrop-blur-xl lg:flex">
			<Link to="/" className="flex items-center gap-2.5 px-2" aria-label={t("home")}>
				<Logo size={34} decorative />
				<span className="text-lg font-semibold tracking-tight">EM3</span>
			</Link>

			<button
				onClick={onSearch}
				aria-keyshortcuts={`${isApple ? "Meta" : "Control"}+K`}
				className="flex items-center gap-2 rounded-xl border hairline bg-base-100 px-3 py-2 text-sm text-base-content/70 transition hover:text-base-content"
			>
				<MagnifyingGlassIcon size={16} />
				<span className="grow text-left">{t("jumpToCourse")}</span>
				<kbd className="kbd kbd-xs">{MOD_LABEL}K</kbd>
			</button>

			<nav className="flex flex-col gap-0.5" aria-label={t("mainNav")}>
				{visibleNav().map((n, i) => (
					<NavLink key={n.to} to={n.to} layoutGroup="side-nav" hint={String(i + 1)} badge={n.to === "/mail" ? mailUnread : undefined}>
						<n.icon size={19} weight={pathname === n.to || (n.to !== "/" && pathname.startsWith(n.to)) ? "fill" : "regular"} />
						{n.label}
					</NavLink>
				))}
			</nav>

			<div className="flex min-h-36 flex-1 flex-col">
				<h2 id="side-courses" className="mb-2 px-3 text-xs font-medium tracking-wide text-base-content/70">
					{current ? `${current.label}` : t("thisSemester")}
				</h2>
				<nav aria-labelledby="side-courses" className="-mx-1 flex-1 overflow-y-auto px-1 py-0.5">
					{visible.map(({ c, look }) => {
						const live = moment.now?.courseId === c.id;
						const active = pathname.startsWith(`/courses/${c.id}`);
						return (
							<Link
								key={c.id}
								to="/courses/$courseId"
								params={{ courseId: String(c.id) }}
								className={`group relative flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm transition-colors ${active ? "bg-base-content/[0.07] text-base-content" : "text-base-content/75 hover:bg-base-content/[0.04]"}`}
							>
								<CourseGlyph look={look} size="sm" />
								<span className="truncate" lang={look.titleLang}>
									{look.title}
								</span>
								{live && (
									<span className="ml-auto flex items-center gap-1 text-[0.7rem] font-medium" style={{ color: courseText(look.color) }}>
										<span className="status status-sm motion-safe:animate-pulse" style={{ backgroundColor: look.color }} />
										{t("inClass")}
									</span>
								)}
							</Link>
						);
					})}
				</nav>
			</div>

			<div className="-mb-3 flex flex-col">
				<Link to="/update" className="flex items-center gap-3 rounded-xl px-3 py-1.5 text-sm text-base-content/70 hover:text-base-content">
					<SparkleIcon size={18} />
					{tu("title")}
					<span className="ml-auto text-xs tabular-nums">v{CURRENT_VERSION}</span>
				</Link>
				<button onClick={onHelp} className="flex items-center gap-3 rounded-xl px-3 py-1.5 text-sm text-base-content/70 hover:text-base-content">
					<KeyboardIcon size={18} />
					{t("shortcuts")}
					<span className="ml-auto flex gap-0.5">
						<kbd className="kbd kbd-xs">{MOD_LABEL}</kbd>
						<kbd className="kbd kbd-xs">/</kbd>
					</span>
				</button>
			</div>

			{me && (
				<Link to="/settings" aria-label={t("account", me.fullname)} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-base-content/[0.04]">
					<Avatar me={me} size={32} />
					<div className="min-w-0 text-sm leading-tight">
						<p className="truncate font-medium">{me.firstname}</p>
						<p className="truncate text-xs text-base-content/70">{me.lastname}</p>
					</div>
				</Link>
			)}
		</aside>
	);
}

function MobileMailButton() {
	const { data } = useMailUnread();
	return (
		<Link to="/mail" className="btn btn-ghost btn-sm btn-circle indicator" aria-label={data ? t("mailUnread", data) : t("navMail")}>
			{!!data && <span className="indicator-item badge badge-xs badge-primary">{data}</span>}
			<EnvelopeSimpleIcon size={19} />
		</Link>
	);
}

function MobileTopBar({ onSearch }: { onSearch: () => void }) {
	return (
		<header className="surface sticky top-0 z-30 flex items-center gap-3 border-x-0 border-t-0 px-4 py-2.5 lg:hidden" style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}>
			<Link to="/" className="flex items-center gap-2" aria-label={t("home")}>
				<Logo size={28} decorative />
				<span className="font-semibold tracking-tight">EM3</span>
			</Link>
			<div className="grow" />
			{mailSupported() && <MobileMailButton />}
			<Link to="/calendar" className="btn btn-ghost btn-sm btn-circle" aria-label={t("navCalendar")}>
				<CalendarDotsIcon size={19} />
			</Link>
			<Link to="/timetable" className="btn btn-ghost btn-sm btn-circle" aria-label={t("navTimetable")}>
				<TableIcon size={19} />
			</Link>
			<button className="btn btn-ghost btn-sm btn-circle" onClick={onSearch} aria-label={t("searchCourses")}>
				<MagnifyingGlassIcon size={19} />
			</button>
		</header>
	);
}

function MobileDock() {
	const { pathname } = useLocation();
	return (
		<nav aria-label={t("mainNav")} className="dock dock-md surface z-40 border-x-0 border-b-0 lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
			{DOCK.map(to => {
				const n = NAV.find(x => x.to === to)!;
				const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
				return (
					<Link key={to} to={to} aria-current={active ? "page" : undefined} className={active ? "dock-active text-primary" : "text-base-content/70"}>
						<motion.span whileTap={{ scale: 0.85 }}>
							<n.icon size={23} weight={active ? "fill" : "regular"} />
						</motion.span>
						<span className="dock-label">{n.label}</span>
					</Link>
				);
			})}
		</nav>
	);
}
