// Only fixed labels cross the sandbox boundary. Never use a URL, search value,
// document title, exception message or Moodle identifier as a label.
export const pages: ReadonlyMap<string, string> = new Map([
	["/welcome", "welcome"],
	["/login", "login"],
	["/sso", "sso"],
	["/update", "updates"],
	["/app/", "dashboard"],
	["/app/courses", "courses"],
	["/app/courses/$courseId", "course"],
	["/app/courses/$courseId/assign/$cmid", "assignment"],
	["/app/courses/$courseId/quiz/$cmid", "quiz"],
	["/app/courses/$courseId/quiz/$cmid/attempt", "quiz-attempt"],
	["/app/courses/$courseId/assign/$cmid/grade", "grading"],
	["/app/courses/$courseId/announce", "compose-announcement"],
	["/app/courses/$courseId/quiz-builder", "quiz-builder"],
	["/app/courses/$courseId/write", "editor"],
	["/app/courses/$courseId/discussion/$discussionId", "discussion"],
	["/app/tasks", "tasks"],
	["/app/announcements", "announcements"],
	["/app/mail", "mail"],
	["/app/calendar", "calendar"],
	["/app/timetable", "timetable"],
	["/app/settings", "settings"]
]);

const courseTabs = ["course_materials", "course_assignments", "course_announcements", "course_grades", "course_teach"] as const;
export const actions = [
	...courseTabs,
	"allocation_saved",
	"announcement_post_error",
	"announcement_posted",
	"announcements_filter",
	"announcements_mark_all",
	"appearance_reset",
	"assignment_file_added",
	"assignment_file_rejected",
	"assignment_save_error",
	"assignment_save_start",
	"assignment_saved",
	"cache_refresh",
	"calendar_day",
	"calendar_month",
	"calendar_today",
	"calendar_two_weeks",
	"calendar_week",
	"changelog_open",
	"client_error",
	"course_color",
	"course_hide",
	"course_icon",
	"course_pin",
	"course_unhide",
	"course_unpin",
	"courses_search",
	"discord_connected",
	"discord_removed",
	"e3_continue",
	"e3_prompt",
	"editor_copy",
	"feedback_upload",
	"feedback_upload_error",
	"file_download",
	"file_download_error",
	"grade_release_error",
	"grades_schedule_cancelled",
	"grades_export",
	"grades_import",
	"grades_import_error",
	"grades_released",
	"grades_scheduled",
	"grading_error",
	"grading_saved",
	"language_change",
	"login_error",
	"login_start",
	"login_success",
	"logout",
	"mail_folder",
	"mail_open",
	"mail_read_toggle",
	"mail_reply_external",
	"mail_search",
	"mail_thread",
	"materials_search",
	"materials_sort",
	"media_open",
	"mode_later",
	"mode_local",
	"mode_server",
	"notification_test_error",
	"notification_test_ok",
	"pdf_load_error",
	"pdf_loaded",
	"pdf_open",
	"pdf_share",
	"pdf_share_error",
	"prefs_sync_error",
	"prefs_sync_unauthorized",
	"push_blocked",
	"push_disabled",
	"push_enabled",
	"push_error",
	"pwa_accepted",
	"pwa_dismissed",
	"pwa_installed",
	"pwa_launch",
	"pwa_prompt",
	"quiz_finish_error",
	"quiz_finished",
	"quiz_paste_open",
	"quiz_practice_ai",
	"quiz_practice_copy",
	"quiz_review_copy",
	"quiz_review_select",
	"quiz_start_error",
	"quiz_started",
	"quiz_xml_export",
	"recent_file_open",
	"release_notes_shown",
	"reminder_save_error",
	"reminder_settings_saved",
	"reminders_disabled",
	"reminders_enabled",
	"search_open",
	"search_select",
	"semester_jump",
	"server_link_error",
	"server_link_success",
	"session_lost",
	"settings_export",
	"settings_import",
	"settings_import_error",
	"settings_reset",
	"settings_reset_undo",
	"shortcuts_open",
	"sso_error",
	"sso_start",
	"sso_success",
	"submissions_export",
	"syllabus_open",
	"sync_retry",
	"task_restore",
	"task_skip",
	"tasks_hide_done",
	"tasks_show_done",
	"theme_change",
	"timetable_add_slot",
	"timetable_edit_code",
	"timetable_import_empty",
	"timetable_import_error",
	"timetable_import_filled",
	"timetable_import_start",
	"timetable_remove_slot",
	"timetable_reset",
	"unhandled_rejection",
	"unread_filter",
	"welcome_dashboard",
	"welcome_login",
	"zip_download",
	"zip_error",
	"zip_incomplete",
	"zip_ready"
] as const;
type Action = (typeof actions)[number];
type Hit = { path: string; title: string; name?: Action };

let frame: HTMLIFrameElement | undefined;
let ready = false;
const pending: Hit[] = [];

function send(hit: Hit) {
	if (!import.meta.env.PROD || navigator.doNotTrack === "1" || navigator.doNotTrack === "yes") return;
	const domain = import.meta.env.VITE_ANALYTICS_DOMAIN?.trim();
	const scriptUrl = import.meta.env.VITE_ANALYTICS_SCRIPT_URL?.trim();
	const websiteId = import.meta.env.VITE_UMAMI_WEBSITE_ID?.trim();
	const gaMeasurementId = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim();
	if ((!scriptUrl && !gaMeasurementId) || (domain && location.hostname !== domain)) return;

	// A sandbox without allow-same-origin has an opaque origin.
	if (ready) return frame?.contentWindow?.postMessage(hit, "*");
	if (pending.length < 50) pending.push(hit);
	if (frame) return;
	const el = document.createElement("iframe");
	el.hidden = true;
	el.title = "Analytics";
	el.setAttribute("sandbox", "allow-scripts");
	el.setAttribute("data-analytics-frame", "");
	el.referrerPolicy = "no-referrer";
	el.src = new URL("_analytics/", new URL(import.meta.env.BASE_URL, location.href)).href;
	el.addEventListener(
		"load",
		() => {
			el.contentWindow?.postMessage({ scriptUrl, websiteId, gaMeasurementId }, "*");
			ready = true;
			for (const item of pending.splice(0)) el.contentWindow?.postMessage(item, "*");
		},
		{ once: true }
	);
	frame = el;
	document.body.append(el);
}

export function createTracker(record: (hit: Hit) => void) {
	let lastTab: Action | undefined;
	let current: Hit | undefined;
	function trackPageview(routeId: string) {
		lastTab = undefined;
		const page = pages.get(routeId);
		current = page ? { path: "/" + page, title: "EM3 · " + page } : undefined;
		if (current) record(current);
	}

	function trackAction(name: Action) {
		if (!current || !actions.includes(name)) return;
		if (courseTabs.some(tab => tab === name)) {
			if (current.path !== "/course" || lastTab === name) return;
			lastTab = name;
		}
		record({ ...current, name });
	}

	return { trackPageview, trackAction };
}
// A blocked iframe or missing browser API must never change the outcome of an operation.
export const { trackPageview, trackAction } = createTracker(hit => {
	try {
		send(hit);
	} catch {
		/* Analytics is optional. */
	}
});
