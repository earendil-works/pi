// What a session's agent parts report (`reports.ts`): a failure once while it lasts and again once it worked in between;
// a list's refused entries reported as they come, forgotten once given right (and reported anew when refused again);
// a slot gone keeps nothing. Each report is the slot's key and the error.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { Reports } from "../reports.ts";

let errors: string[];

beforeEach(() => {
	errors = [];
	mock.method(console, "error", (...args: unknown[]) => errors.push(args.join(" ")));
});

afterEach(() => mock.restoreAll());

/** How many reports name `text`. */
const reports = (text: string) => errors.filter((line) => line.includes(text)).length;

describe("reports", () => {
	it("reports a failure once while it lasts, again once it worked, and by slot and reason", () => {
		const r = new Reports(ids.session("s1"));
		r.failed("a", "part", new Error("part broke"));
		r.failed("a", "part", new Error("part broke"));
		r.failed("a", "env", new Error("env broke"));
		r.failed("b", "part", new Error("part broke"));
		assert.deepEqual([reports("part broke"), reports("env broke")], [2, 1]);
		r.worked("a", "env");
		r.failed("a", "part", new Error("part broke"));
		r.failed("a", "env", new Error("env broke"));
		assert.deepEqual([reports("part broke"), reports("env broke")], [2, 2]);
		assert.ok(errors.every((line) => line.includes("pi-roam harness: session s1: ")));
	});

	it("reports a list's refused entries as they come, forgetting those given right since", () => {
		const r = new Reports(ids.session("s1"));
		r.refused("a", "tools", new Map([["x", new Error("x refused")]]));
		r.refused(
			"a",
			"tools",
			new Map([
				["x", new Error("x refused")],
				["y", new Error("y refused")],
			]),
		);
		r.refused("a", "kind tools", new Map([["x", new Error("x refused")]]));
		assert.deepEqual([reports("x refused"), reports("y refused")], [2, 1], "each list its own");
		r.refused("a", "tools", new Map([["y", new Error("y refused")]]));
		r.refused("a", "tools", new Map([["x", new Error("x refused")]]));
		assert.deepEqual([reports("x refused"), reports("y refused")], [3, 1], "x left out in between: reported anew");
		r.refused("a", "tools", new Map());
		r.refused("a", "tools", new Map([["y", new Error("y refused")]]));
		assert.equal(reports("y refused"), 2);
	});

	it("keeps nothing of a slot gone", () => {
		const r = new Reports(ids.session("s1"));
		r.failed("a", "part", new Error("part broke"));
		r.refused("a", "providers", new Map([["one", new Error("one refused")]]));
		r.gone("a");
		r.failed("a", "part", new Error("part broke"));
		r.refused("a", "providers", new Map([["one", new Error("one refused")]]));
		assert.deepEqual([reports("part broke"), reports("one refused")], [2, 2]);
	});
});
