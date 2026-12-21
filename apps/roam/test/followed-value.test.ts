// A value the base keeps for the objects following it (`src/followed-value.ts`): an attach starts at the value now, a
// new value reaches every attached observer whole, a detached observer gets nothing more and is let go of, and its end
// ends every observer.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { FollowedValue } from "../src/followed-value.ts";
import { recording } from "./observer.ts";

describe("a followed value", () => {
	it("starts each attach at the value now and gives every observer each new value whole", async () => {
		const value = new FollowedValue<number[]>([1]);
		const a = recording<number[]>();
		const first = await value.attach(a, context);
		assert.deepEqual(first?.value, [1]);
		const b = recording<number[]>();
		await value.attach(b, context);
		const next = [1, 2];
		value.set(next);
		assert.equal(a.values[0], next);
		assert.equal(b.values[0], next);
		assert.equal(value.value, next);
	});

	it("gives a detached observer nothing more and keeps none", async () => {
		const value = new FollowedValue<number>(0);
		const observer = recording<number>();
		const attached = await value.attach(observer, context);
		assert.equal(value.observers, 1);
		attached?.detach();
		value.set(1);
		assert.deepEqual(observer.values, []);
		assert.equal(value.observers, 0);
	});

	it("ends every observer at its end, lets them go, takes no new value and ends a later attach at once", async () => {
		const value = new FollowedValue<number>(0);
		const observer = recording<number>();
		await value.attach(observer, context);
		value.end({ kind: "ended" });
		assert.deepEqual(observer.ended, { kind: "ended" });
		assert.equal(value.observers, 0);
		value.set(1);
		assert.equal(value.value, 0, "a set after the end changes nothing");
		const late = recording<number>();
		await value.attach(late, context);
		assert.deepEqual(late.ended, { kind: "ended" });
		assert.equal(value.observers, 0);
	});
});
