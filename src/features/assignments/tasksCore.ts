import type { Assignment, SubmissionStatus } from "../../lib/moodle/types";
import type { ParsedCourseBase } from "../courses/parseCore";
import { type Quiz, type QuizAttempt, quizState } from "../quizzes/rules";
import { type ListState, taskState, withSkip } from "./rules";

export interface TaskCore<C extends ParsedCourseBase = ParsedCourseBase> {
	key: string;
	kind: "assign" | "quiz";
	course: C;
	name: string;
	/** Unix seconds; 0 = no deadline. */
	due: number;
	opens: number;
	cutoff: number;
	state: ListState;
	assignment?: Assignment;
	status?: SubmissionStatus;
	cmid: number;
	/** Classroom exercise: short submission window, usually on-site. */
	inClass: boolean;
}

const IN_CLASS = /課堂|隨堂|in[- ]?class|on[- ]?site|lab|練習|exercise|quiz/i;

export function isInClass(name: string, opens: number, due: number) {
	const window = opens && due ? due - opens : Infinity;
	return window <= 4 * 3600 || (IN_CLASS.test(name) && window <= 26 * 3600);
}

export interface BuildTasksInput<C extends ParsedCourseBase = ParsedCourseBase> {
	byId: Map<number, C>;
	assignments: Assignment[];
	quizzes: Quiz[];
	getStatus: (assignId: number) => SubmissionStatus | undefined;
	attemptsByQuiz: Record<number, QuizAttempt[]>;
	skipSubmit: Record<number, unknown> | Set<number>;
	now?: number;
}

export function buildTasks<C extends ParsedCourseBase = ParsedCourseBase>({
	byId,
	assignments,
	quizzes,
	getStatus,
	attemptsByQuiz,
	skipSubmit,
	now = Date.now() / 1000
}: BuildTasksInput<C>): { tasks: TaskCore<C>[]; missing: number } {
	const out: TaskCore<C>[] = [];
	let missing = 0;
	const isSkipped = (cmid: number) => (skipSubmit instanceof Set ? skipSubmit.has(cmid) : !!skipSubmit[cmid]);

	for (const a of assignments) {
		const course = byId.get(a.course);
		if (!course || a.nosubmissions) continue;
		const status = getStatus(a.id);
		if (!status) missing++;
		out.push({
			key: `a${a.id}`,
			kind: "assign",
			course,
			name: a.name,
			due: a.duedate,
			opens: a.allowsubmissionsfromdate,
			cutoff: a.cutoffdate,
			state: withSkip(taskState(a, status, now), isSkipped(a.cmid)),
			assignment: a,
			status,
			cmid: a.cmid,
			inClass: isInClass(a.name, a.allowsubmissionsfromdate, a.duedate)
		});
	}

	for (const q of quizzes) {
		const course = byId.get(q.course);
		if (!course || q.visible === false) continue;
		const state = quizState(q, attemptsByQuiz[q.id] ?? [], now);
		out.push({
			key: `q${q.id}`,
			kind: "quiz",
			course,
			name: q.name,
			due: q.timeclose,
			opens: q.timeopen,
			cutoff: q.timeclose,
			state,
			cmid: q.coursemodule,
			inClass: isInClass(q.name, q.timeopen, q.timeclose)
		});
	}

	out.sort((x, y) => (x.due || Infinity) - (y.due || Infinity));
	return { tasks: out, missing };
}
