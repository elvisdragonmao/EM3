import type { InlineFile } from "../../lib/moodle/types";
import type { TaskState } from "../assignments/rules";

export interface Quiz {
	id: number;
	course: number;
	coursemodule: number;
	name: string;
	intro?: string;
	introfiles?: InlineFile[];
	timeopen: number;
	timeclose: number;
	timelimit: number;
	/** Attempts allowed; 0 = unlimited. */
	attempts: number;
	/** Maximum grade the quiz is scaled to. */
	grade: number;
	/** Sum of the question marks (raw attempt score is out of this). */
	sumgrades: number;
	decimalpoints?: number;
	/** 1 highest, 2 average, 3 first, 4 last attempt. */
	grademethod?: number;
	visible?: boolean;
	/** "sequential" quizzes can't go back to earlier pages. */
	navmethod?: "free" | "sequential";
	/** What happens when time runs out: submit, a grace period to submit, or abandon. */
	overduehandling?: "autosubmit" | "graceperiod" | "autoabandon";
}

export interface QuizAttempt {
	id: number;
	quiz: number;
	attempt: number;
	state: "inprogress" | "overdue" | "finished" | "abandoned";
	/** Raw score; null while hidden by the review settings or not graded yet. */
	sumgrades: number | null;
	timestart: number;
	timefinish: number;
	/** Page the student was last on (0-based). */
	currentpage?: number;
}

/** A finished attempt counts as done; graded once E3 shows its score. */
export function quizState(q: Quiz, attempts: QuizAttempt[], now = Date.now() / 1000): TaskState {
	const done = attempts.filter(a => a.state === "finished");
	if (done.some(a => a.sumgrades !== null)) return "graded";
	if (done.length) return "submitted";
	if (q.timeopen > now) return "upcoming";
	if (q.timeclose && q.timeclose < now) return "closed";
	return "todo";
}
