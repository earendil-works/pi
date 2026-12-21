// `againWhen` (`again-when.ts`, target §6): a part's `again` that calls `refresh` when a decision on one of the watched
// values changes (compared with `===` to the decision on the value the part was given with), once, and stops watching
// when stopped.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type PiRoamPrincipal,
	plugin,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { collected } from "../../../test/until.ts";
import { againWhen } from "../again-when.ts";

const testNames = plugin("test");

const Lists = testNames.local("lists", { version: 1, params: {}, members: {} });

let host: Host<PiRoamPrincipal> | undefined;

afterEach(async () => {
	await host?.close(context);
	host = undefined;
});

/** Two lists the test sets: writables of a host-lifetime object. */
async function lists(): Promise<readonly Writable<readonly string[]>[]> {
	const made: Writable<readonly string[]>[] = [];
	host = createHost<PiRoamPrincipal>({ onError: (error) => assert.fail(JSON.stringify(error)) });
	const facet = defineFacet((h) =>
		h.serve(Lists, (_params, self) => {
			made.push(self.writable<readonly string[]>([]), self.writable<readonly string[]>(["x"]));
			return {};
		}),
	);
	await host.load([{ name: "test", facet }], context);
	await host.get(Lists, {}, context);
	return made;
}

/** Lets the watches attach and deliver their frames. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("againWhen", () => {
	it("refreshes once when a decision changes, not when it stays equal, and stops watching", async () => {
		const [empty, full] = await lists();
		let refreshes = 0;
		const stop = againWhen([empty!, full!], (list) => list.length > 0)(() => refreshes++);
		await settled();
		full!.set(["x", "y"]);
		await settled();
		assert.equal(refreshes, 0);
		empty!.set(["a"]);
		full!.set([]);
		await settled();
		assert.equal(refreshes, 1);
		stop();
		empty!.set([]);
		await settled();
		assert.equal(refreshes, 1);
	});

	it("counts a change made while its watches attach", async () => {
		const [empty] = await lists();
		let refreshes = 0;
		againWhen([empty!], (list) => list.length > 0)(() => refreshes++);
		empty!.set(["a"]);
		await settled();
		assert.equal(refreshes, 1);
	});

	it("ends its watches when stopped while they attach, and lets go of the refresh", async () => {
		const [empty] = await lists();
		let refreshes = 0;
		let refresh: (() => void) | undefined = () => refreshes++;
		const ref = new WeakRef(refresh);
		againWhen([empty!], (list) => list.length > 0)(refresh)();
		refresh = undefined;
		await settled();
		empty!.set(["a"]);
		await settled();
		assert.equal(refreshes, 0);
		assert.ok(await collected([ref]));
	});
});
