import assert from "node:assert/strict";
import test from "node:test";
import { ciVerdict, waitForCi } from "./release-ci.mjs";

const run = (status, conclusion, html_url = "https://example.test/run") => ({ status, conclusion, html_url });
const red = run("completed", "failure");
const green = run("completed", "success");
const running = run("in_progress", null);

test("a commit passed once any of its runs succeeded", () => {
	assert.deepEqual(ciVerdict([green]), { kind: "passed" });
	assert.deepEqual(ciVerdict([red, green]), { kind: "passed" });
	assert.deepEqual(ciVerdict([running, green]), { kind: "passed" });
});

test("a commit without a success is running, failed or never ran", () => {
	assert.deepEqual(ciVerdict([]), { kind: "none" });
	assert.deepEqual(ciVerdict([running, red]), { kind: "running" });
	assert.deepEqual(ciVerdict([red]), { kind: "failed", url: "https://example.test/run" });
	assert.deepEqual(ciVerdict([run("completed", "cancelled")]), { kind: "failed", url: "https://example.test/run" });
});

test("waits while CI runs, and takes only a success", async () => {
	const answers = (...lists) => ({ fetchRuns: async () => lists.shift(), pollMs: 0 });
	await waitForCi("abc", answers([running], [running], [green]));
	await assert.rejects(waitForCi("abc", answers([running], [red])), /CI failed for abc: https:\/\/example\.test\/run/);
	await assert.rejects(waitForCi("abc", answers([])), /CI has no run for abc/);
});
