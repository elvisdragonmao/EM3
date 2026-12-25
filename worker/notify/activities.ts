import type { Assignment, AssignmentsResponse, EnrolledCourse } from "../../src/lib/moodle/types";
import { callAs, type User } from "../auth";
import { open, seal } from "../crypto";
import type { Env } from "../env";

export interface Activity {
	cmid: number;
	kind: "assign" | "quiz";
	course: { id: number; fullname: string };
	name: string;
	opens: number;
	due: number;
}

interface MoodleQuiz {
	coursemodule: number;
	course: number;
	name: string;
	timeopen?: number;
	timeclose?: number;
	visible?: boolean | number;
}

type Course = Activity["course"];

// Keep only the fields needed to label notices. Never share enrolments across accounts.
async function activeCourses(env: Env, user: User, at: number, cache?: string | null): Promise<Course[]> {
	if (cache) {
		try {
			const entry = JSON.parse(await open(env.TOKEN_KEY, cache));
			if (entry.user === user.id && entry.expires > at) return entry.courses;
		} catch {
			/* Refresh an unreadable cache. */
		}
	}
	const enrolled = await callAs<EnrolledCourse[]>(env, user, "core_enrol_get_users_courses", { userid: user.moodle_userid, returnusercount: 0 });
	const courses = enrolled.filter(c => c.visible && c.startdate <= at && (!c.enddate || c.enddate > at)).map(c => ({ id: c.id, fullname: c.fullname }));
	if (cache !== undefined) {
		const value = await seal(env.TOKEN_KEY, JSON.stringify({ user: user.id, expires: at + 1800, courses }));
		await env.DB.prepare("UPDATE notify_settings SET course_cache=? WHERE user_id=? AND new_activities=1").bind(value, user.id).run();
	}
	return courses;
}

export async function fetchActivities(env: Env, user: User, at: number, cache?: string | null): Promise<Activity[]> {
	const courses = new Map((await activeCourses(env, user, at, cache)).map(c => [c.id, c]));
	if (!courses.size) return [];
	const params = { courseids: [...courses.keys()] };
	const [assign, quiz] = await Promise.all([
		callAs<AssignmentsResponse>(env, user, "mod_assign_get_assignments", params),
		callAs<{ quizzes: MoodleQuiz[] }>(env, user, "mod_quiz_get_quizzes_by_courses", params)
	]);
	const result: Activity[] = [];
	for (const group of assign.courses) {
		const course = courses.get(group.id);
		if (!course) continue;
		for (const a of group.assignments as (Assignment & { visible?: boolean | number })[]) {
			if (a.nosubmissions || a.visible === false || a.visible === 0) continue;
			result.push({ cmid: a.cmid, course, kind: "assign", name: a.name, opens: a.allowsubmissionsfromdate, due: a.duedate });
		}
	}
	for (const q of quiz.quizzes) {
		const course = courses.get(q.course);
		// Moodle can return a quiz's basic metadata even if its settings are unavailable to the user.
		if (!course || q.visible === false || q.visible === 0 || q.timeopen === undefined || q.timeclose === undefined) continue;
		result.push({ cmid: q.coursemodule, course, kind: "quiz", name: q.name, opens: q.timeopen, due: q.timeclose });
	}
	return result;
}

export function planActivities(activities: Activity[], previous: number[] | null, at: number) {
	const seen = new Set(previous ?? []);
	const send: Activity[] = [];
	for (const a of activities) {
		if (a.opens > at || seen.has(a.cmid)) continue;
		// Learn already open activities when enabled, and never notify about an expired one.
		if (previous === null || (a.due > 0 && a.due <= at)) seen.add(a.cmid);
		else send.push(a);
	}
	send.sort((a, b) => (a.due || Infinity) - (b.due || Infinity));
	return { seen, send };
}

export function activityUrl(origin: string, a: Activity) {
	return `${origin}/#/courses/${a.course.id}/${a.kind}/${a.cmid}`;
}
