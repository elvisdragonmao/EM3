import type { Slot } from "@/features/timetable/periods";
import { timesSource } from "@/features/timetable/source";
import { getMoodleBaseUrl } from "@/lib/moodle/client";
import { DEFAULT_MOODLE_URL } from "@/lib/moodle/site";
import type { LanguagePref } from "@/i18n";
import { t } from "./messages";
import { create } from "zustand";
import { persist } from "zustand/middleware";

// Everything here is personal, client-only configuration. It lives in
// localStorage and never goes back to E3, so customising is always safe.

export interface CourseLook {
	color?: string;
	icon?: string;
	nickname?: string;
	hidden?: boolean;
	pinned?: boolean;
}

export interface TimetableEntry {
	slots: Slot[];
	room?: string;
}

export type MotionPref = "full" | "reduced";
/** "submit": the student doesn't need to hand it in (a teammate did); "grading": the grader doesn't need to grade it. */
export type SkipKind = "submit" | "grading";
export type CalendarSpan = "week" | "twoWeeks" | "month";

export interface Prefs {
	/** How EM3 greets the user; empty = E3 first name. */
	nickname: string;
	/** UI language; "system" follows the browser. */
	language: LanguagePref;
	theme: string;
	motion: MotionPref;
	/** Single-key shortcuts (j, k, f, 1–8…); off for speech input and switch users. */
	singleKeyShortcuts: boolean;
	/** Range of the dashboard calendar. */
	calendarSpan: CalendarSpan;
	/** Range of the calendar page. */
	calendarPageSpan: CalendarSpan;
	showWeekend: boolean;
	/** Reusable feedback phrases for grading (Markdown). */
	snippets: string[];
	/** Course ids → appearance. */
	courses: Record<string, CourseLook>;
	/** NYCU course ids → weekly slots (the original, single-school store). */
	timetable: Record<string, TimetableEntry>;
	/** Other schools: Moodle URL → course ids → weekly slots. Course ids and period codes only mean something on their own site. */
	siteTimetables: Record<string, Record<string, TimetableEntry>>;
	/** Announcement discussion ids the user has opened in EM3 (local only). */
	seen: Record<string, number>;
	/** Assignment cmids → when the student marked them as not needing a submission. The server's reminders read it too. */
	skipSubmit: Record<string, number>;
	/** Assignment cmids → when the grader marked them as not needing grading. */
	skipGrading: Record<string, number>;
}

interface PrefsActions {
	set: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
	setCourse: (id: number, patch: Partial<CourseLook>) => void;
	/** `null` removes the student's entry; where times are filled in for them, that brings those back. */
	setTimetable: (id: number, entry: TimetableEntry | null) => void;
	markSeen: (ids: number[]) => void;
	setSkip: (kind: SkipKind, cmid: number, on: boolean) => void;
	replaceAll: (prefs: Partial<Prefs>) => void;
	reset: () => void;
}

export const DEFAULT_PREFS: Prefs = {
	nickname: "",
	language: "system",
	theme: "system",
	motion: "full",
	singleKeyShortcuts: true,
	calendarSpan: "week",
	calendarPageSpan: "month",
	showWeekend: false,
	courses: {},
	timetable: {},
	siteTimetables: {},
	seen: {},
	skipSubmit: {},
	skipGrading: {},
	// A getter so a reset picks up phrases in the language in use at that moment.
	get snippets() {
		return t("snippets").slice();
	}
};

export const PREFS_STORAGE_KEY = "em3:prefs";
export const PREFS_VERSION = 1;

export const usePrefs = create<Prefs & PrefsActions>()(
	persist(
		set => ({
			...DEFAULT_PREFS,
			set: (key, value) => set({ [key]: value } as Partial<Prefs>),
			setCourse: (id, patch) => set(s => ({ courses: { ...s.courses, [id]: { ...s.courses[id], ...patch } } })),
			setTimetable: (id, entry) =>
				set(s => {
					const site = getMoodleBaseUrl();
					const next = { ...(site === DEFAULT_MOODLE_URL ? s.timetable : s.siteTimetables[site]) };
					// Where class times are filled in (Moodle, or the syllabus on the server version), an entry with
					// no slots is how the student removes one; clearing (null) brings it back.
					if (entry && (entry.slots.length || timesSource())) next[id] = entry;
					else delete next[id];
					return site === DEFAULT_MOODLE_URL ? { timetable: next } : { siteTimetables: { ...s.siteTimetables, [site]: next } };
				}),
			markSeen: ids =>
				set(s => {
					const now = Date.now();
					const seen = { ...s.seen };
					for (const id of ids) seen[id] ??= now;
					return { seen };
				}),
			setSkip: (kind, cmid, on) =>
				set(s => {
					const key = kind === "submit" ? "skipSubmit" : "skipGrading";
					const next = { ...s[key] };
					if (on) next[cmid] = Date.now();
					else delete next[cmid];
					return { [key]: next };
				}),
			replaceAll: prefs => set({ ...DEFAULT_PREFS, ...prefs }),
			reset: () => set(DEFAULT_PREFS)
		}),
		{ name: PREFS_STORAGE_KEY, version: PREFS_VERSION }
	)
);

/** The stored preferences without the store's actions, e.g. to undo a reset with `replaceAll`. */
export function prefsData(): Prefs {
	const { set: _s, setCourse: _c, setTimetable: _t, markSeen: _m, setSkip: _k, replaceAll: _r, reset: _x, ...data } = usePrefs.getState();
	return data;
}

export function exportPrefs(): string {
	return JSON.stringify({ app: "em3", version: PREFS_VERSION, exportedAt: new Date().toISOString(), prefs: prefsData() }, null, "\t");
}

export function importPrefs(json: string) {
	const parsed = JSON.parse(json) as { app?: string; prefs?: Partial<Prefs> };
	if (parsed.app !== "em3" || typeof parsed.prefs !== "object") throw new Error(t("notSettingsFile"));
	const known = Object.fromEntries(Object.entries(parsed.prefs).filter(([k]) => k in DEFAULT_PREFS)) as Partial<Prefs>;
	usePrefs.getState().replaceAll(known);
}
