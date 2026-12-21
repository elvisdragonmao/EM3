import type { EnrolledCourse } from "@/lib/moodle/types";
import { t } from "./messages";
import {
	type CourseKind,
	currentSemester as currentSemesterCore,
	parseCourse as parseCourseCore,
	type ParsedCourseBase,
	parseSemester as parseSemesterCore,
	type SemesterBase,
	semesterRank,
	splitBilingual
} from "./parseCore";

export { type CourseKind, semesterRank, splitBilingual };

export interface Semester extends SemesterBase {
	/** Localized on every read, so a language switch shows the new language. */
	readonly label: string;
	readonly shortLabel: string;
}

export type ParsedCourse = ParsedCourseBase<Semester>;

// A class rather than a plain object: React Query's structural sharing copies
// plain objects, which would freeze the getters into strings.
class ParsedSemester implements Semester {
	constructor(
		readonly code: string,
		readonly year: number,
		readonly term: 1 | 2 | 3
	) {}
	get label() {
		return t("semester", this.year, this.term);
	}
	get shortLabel() {
		return t("semesterShort", this.year, this.term);
	}
}

export function parseSemester(code: string): Semester | null {
	const s = parseSemesterCore(code);
	return s ? new ParsedSemester(s.code, s.year, s.term) : null;
}

export function parseCourse(c: EnrolledCourse): ParsedCourse {
	const base = parseCourseCore(c);
	return {
		...base,
		semester: base.semester ? new ParsedSemester(base.semester.code, base.semester.year, base.semester.term) : null
	};
}

export const kindLabel = (k: CourseKind) => t("kind", k);

/** E3 can list next semester's enrolments before classes start. */
export function currentSemester(courses: ParsedCourse[], now = Date.now() / 1000): Semester | null {
	return currentSemesterCore(courses, now);
}

export function listSemesters(courses: ParsedCourse[]): Semester[] {
	const map = new Map<string, Semester>();
	for (const c of courses) if (c.semester) map.set(c.semester.code, c.semester);
	return [...map.values()].sort((a, b) => semesterRank(b) - semesterRank(a));
}
