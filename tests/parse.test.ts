import assert from "node:assert/strict";
import test from "node:test";
import { currentSemester, parseCourse } from "../src/features/courses/parse.ts";
import type { EnrolledCourse } from "../src/lib/moodle/types.ts";

test("CCU course shortnames give the semester and course code", () => {
	const c = parseCourse({ id: 1, shortname: "115_1_4105402_01", fullname: "Techniques of Network Attacks and Defenses網路安全攻防技術" } as EnrolledCourse);
	assert.equal(c.semester?.code, "1151");
	assert.equal(c.code, "4105402");
	assert.equal(c.kind, "semester");
});

test("a course listed before its start date does not switch the current semester", () => {
	const start = Date.parse("2027-02-15T00:00:00+08:00") / 1000;
	const courses = [
		parseCourse({ fullname: "1151.563040.健走與慢跑", startdate: Date.parse("2026-09-07T00:00:00+08:00") / 1000, enddate: Date.parse("2027-02-28T00:00:00+08:00") / 1000 } as EnrolledCourse),
		parseCourse({ fullname: "1152.563041.健走與慢跑", startdate: start } as EnrolledCourse)
	];
	assert.equal(currentSemester(courses, start - 1)?.code, "1151");
	assert.equal(currentSemester(courses, start)?.code, "1152");
});

test("the latest semester is available when only future courses are listed or a start date is missing", () => {
	const future = parseCourse({ fullname: "1152.563041.健走與慢跑", startdate: 200 } as EnrolledCourse);
	const undated = parseCourse({ fullname: "1151.563040.健走與慢跑" } as EnrolledCourse);
	assert.equal(currentSemester([future], 100)?.code, "1152");
	assert.equal(currentSemester([future, undated], 100)?.code, "1151");
});
