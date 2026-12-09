// Tests of an attempt's own live queries in a version with followed members (ERNDL-1242): a first load let go of.

import { describe, expect, it } from "vitest";
import { OwnLiveQuery } from "../../src/host/own-query.ts";
import type { FramedOwner } from "../../src/state/internal.ts";
import type { LiveQuery } from "../../src/store/live-query.ts";
import type { LiveTarget } from "../../src/store/shared-read.ts";

describe("an own query's first load let go of (ERNDL-1242)", () => {
	it("reports a failure it still meets: nobody awaits it to report it", async () => {
		const reports: unknown[] = [];
		const owner: FramedOwner = { label: "app.owned", report: (error) => void reports.push(error) };
		// Only `abandon` is exercised: it touches neither the source nor the target.
		const query = new OwnLiveQuery({} as LiveQuery, {} as LiveTarget, owner);
		const failure = new Error("the first load failed");
		const loading = Promise.reject(failure);
		query.abandon(loading);
		await loading.catch(() => undefined);
		await Promise.resolve();
		expect(reports).toEqual([failure]);
	});
});
