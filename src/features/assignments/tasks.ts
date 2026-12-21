import { useCourseIndex } from "@/features/courses/api";
import type { ParsedCourse } from "@/features/courses/parse";
import { usePrefs } from "@/features/preferences/store";
import { useQuizAttempts, useQuizzes } from "@/features/quizzes/api";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { submissionStatusQuery, useAssignments, useSubmissionStatuses } from "./api";
import { buildTasks, type TaskCore } from "./tasksCore";

// A "task" is anything with a deadline the student must act on: assignments
// (with live submission state) and quizzes (by close time and own attempts).

export type Task = TaskCore<ParsedCourse>;

/** Current-semester courses minus the ones hidden in EM3. */
export function useActiveCourses() {
	const { currentCourses, ...rest } = useCourseIndex();
	const looks = usePrefs(s => s.courses);
	const active = useMemo(() => currentCourses.filter(c => !looks[c.id]?.hidden), [currentCourses, looks]);
	return { ...rest, currentCourses, active };
}

export function useTasks(courses?: ParsedCourse[]) {
	const { active, byId } = useActiveCourses();
	const scope = courses ?? active;
	const ids = scope.map(c => c.id);
	const assignments = useAssignments(ids);
	const quizzes = useQuizzes(ids);
	const statuses = useSubmissionStatuses((assignments.data ?? []).map(a => a.id));
	const attempts = useQuizAttempts((quizzes.data ?? []).filter(q => q.visible !== false).map(q => q.id));
	const skip = usePrefs(s => s.skipSubmit);
	const qc = useQueryClient();

	const { tasks, missing } = useMemo(
		() =>
			buildTasks({
				byId,
				assignments: assignments.data ?? [],
				quizzes: quizzes.data ?? [],
				// A course page asks for its own batch, but the dashboard's batch already primed each status.
				getStatus: id => statuses.data?.[id] ?? qc.getQueryData(submissionStatusQuery(id).queryKey),
				attemptsByQuiz: attempts.data ?? {},
				skipSubmit: skip
			}),
		[assignments.data, quizzes.data, statuses.data, attempts.data, byId, skip, qc]
	);

	// isLoading, not isPending: a disabled query (no visible quizzes) stays pending forever.
	const statusesPending = (statuses.isLoading && missing > 0) || attempts.isLoading;

	return {
		tasks,
		isPending: assignments.isPending || quizzes.isPending || statusesPending,
		statusesPending,
		error: assignments.error ?? quizzes.error,
		refetch: () => Promise.all([assignments.refetch(), quizzes.refetch(), statuses.refetch(), attempts.refetch()])
	};
}

export const isOpenTask = (t: Task) => t.state === "todo" || t.state === "late";
