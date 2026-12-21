import type { Assignment, InlineFile, SubmissionStatus } from "../../lib/moodle/types";

export type TaskState = "upcoming" | "todo" | "late" | "closed" | "submitted" | "graded";
/** A task's state in lists: an assignment the student marked as not needing a submission is "skipped" until it is handed in anyway. */
export type ListState = TaskState | "skipped";

export function submissionFiles(status: SubmissionStatus | undefined): InlineFile[] {
	const sub = status?.lastattempt?.submission ?? status?.lastattempt?.teamsubmission;
	return sub?.plugins?.find(p => p.type === "file")?.fileareas?.flatMap(a => a.files ?? []) ?? [];
}

/** Handed in, graded or marked as not needed: nothing left to do. */
export const isDoneState = (s: ListState) => s === "submitted" || s === "graded" || s === "skipped";

/** The state shown in lists: a submission or a grade wins over the student's mark. */
export const withSkip = (state: TaskState, skipped: boolean): ListState => (skipped && state !== "submitted" && state !== "graded" ? "skipped" : state);

export function taskState(a: Assignment, status: SubmissionStatus | undefined, now = Date.now() / 1000): TaskState {
	const sub = status?.lastattempt?.submission ?? status?.lastattempt?.teamsubmission;
	if (status?.feedback || status?.lastattempt?.graded) return "graded";
	if (sub?.status === "submitted") return "submitted";
	if (a.allowsubmissionsfromdate && a.allowsubmissionsfromdate > now) return "upcoming";
	const extension = status?.lastattempt?.extensionduedate ?? 0;
	const due = Math.max(a.duedate, extension);
	if (!due || due > now) return "todo";
	if (a.cutoffdate && a.cutoffdate < now) return "closed";
	return "late";
}

export interface AssignRules {
	fileEnabled: boolean;
	textEnabled: boolean;
	maxFiles: number;
	maxBytes: number;
	accept: string[];
	wordLimit?: number;
}

const cfg = (a: Assignment, plugin: string, name: string) => a.configs.find(c => c.subtype === "assignsubmission" && c.plugin === plugin && c.name === name)?.value;

/** E3 mixes extension lists with Moodle type groups ("document"). Expand the common groups. */
export const TYPE_GROUPS: Record<string, string[]> = {
	document: [".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt"],
	presentation: [".ppt", ".pptx", ".odp", ".key"],
	spreadsheet: [".xls", ".xlsx", ".ods", ".csv"],
	archive: [".zip", ".rar", ".7z", ".tar", ".gz"],
	image: [".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic"],
	web_image: [".jpg", ".jpeg", ".png", ".gif", ".webp"],
	audio: [".mp3", ".m4a", ".wav"],
	video: [".mp4", ".mov", ".webm"],
	html_track: [".vtt"]
};

export function assignRules(a: Assignment): AssignRules {
	const raw = (cfg(a, "file", "filetypeslist") ?? "")
		.split(/[,;\s]+/)
		.map(s => s.trim().toLowerCase())
		.filter(Boolean);
	const accept = [...new Set(raw.flatMap(t => TYPE_GROUPS[t] ?? (t.startsWith(".") ? [t] : t === "*" ? [] : [`.${t}`])))];
	return {
		fileEnabled: cfg(a, "file", "enabled") === "1",
		textEnabled: cfg(a, "onlinetext", "enabled") === "1",
		maxFiles: Number(cfg(a, "file", "maxfilesubmissions") ?? 20),
		maxBytes: Number(cfg(a, "file", "maxsubmissionsizebytes") ?? 0),
		accept,
		wordLimit: Number(cfg(a, "onlinetext", "wordlimit") ?? 0) || undefined
	};
}
