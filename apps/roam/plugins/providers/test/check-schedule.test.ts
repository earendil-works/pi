// A background check's timer (`check-schedule.ts`), on a mocked clock: a check runs once due and not before, at once
// when its due time moves into the past, never while paused (one due meanwhile runs at its resume), and the loop ends
// with its context.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/pi-roam/v1";
import { CheckSchedule } from "../check-schedule.ts";

/** A schedule running a check that counts itself and makes the next one never due, until `stop`. */
type Running = {
	readonly schedule: CheckSchedule;
	/** How many checks ran. */
	checks(): number;
	/** Resolves at the next check. */
	nextCheck(): Promise<void>;
	/** Ends the loop's context: the loop's own end. */
	stop(): Promise<void>;
};

let running: Running | undefined;

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
});

afterEach(async () => {
	await running?.stop().catch(() => {});
	running = undefined;
	mock.timers.reset();
});

/** Starts `schedule`'s loop (see `Running`). */
function start(schedule: CheckSchedule): Running {
	let checks = 0;
	let next = Promise.withResolvers<void>();
	const { context: ctx, cancel } = withCancel(context);
	const loop = schedule.run(async () => {
		checks++;
		schedule.dueAt(Number.POSITIVE_INFINITY);
		next.resolve();
		next = Promise.withResolvers<void>();
	}, ctx);
	running = {
		schedule,
		checks: () => checks,
		nextCheck: () => next.promise,
		stop: () => {
			cancel();
			return loop;
		},
	};
	return running;
}

/** Lets every timer and promise settled so far run on (no time passes). */
function settled(): Promise<void> {
	return new Promise((resolve) => setImmediate(resolve));
}

describe("a due time", () => {
	it("runs the check once it is reached, not before", async () => {
		const schedule = new CheckSchedule();
		schedule.dueIn(60_000);
		const { checks, nextCheck } = start(schedule);
		await settled();
		mock.timers.tick(59_999);
		await settled();
		assert.equal(checks(), 0, "not yet due");
		const checked = nextCheck();
		mock.timers.tick(1);
		await checked;
		assert.equal(checks(), 1);
	});

	it("runs a check at once when it moves into the past, waking the loop", async () => {
		const schedule = new CheckSchedule();
		const { checks, nextCheck } = start(schedule);
		await settled();
		assert.equal(checks(), 0, "never due");
		const checked = nextCheck();
		schedule.dueAt(0);
		await checked;
		assert.equal(checks(), 1);
	});
});

describe("a pause", () => {
	it("holds a due check back until the resume, which runs it at once", async () => {
		const schedule = new CheckSchedule();
		schedule.pause();
		schedule.dueAt(0);
		const { checks, nextCheck } = start(schedule);
		await settled();
		mock.timers.tick(60 * 60_000);
		await settled();
		assert.equal(checks(), 0, "paused");
		const checked = nextCheck();
		schedule.resume();
		await checked;
		assert.equal(checks(), 1);
	});
});

describe("the loop", () => {
	it("ends with its context", async () => {
		const schedule = new CheckSchedule();
		schedule.dueIn(60_000);
		const { stop, checks } = start(schedule);
		await settled();
		await assert.rejects(stop());
		assert.equal(checks(), 0);
	});
});
