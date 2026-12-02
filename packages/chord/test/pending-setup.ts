// Loaded by vitest for every test file: a case that fails (its timeout, the hang guard, among the causes) prints the
// waits it was stuck in (`pending.ts`).

import { beforeEach } from "vitest";
import { takePendingWaits } from "./pending.ts";

beforeEach(({ onTestFailed }) => {
	takePendingWaits();
	onTestFailed(() => {
		const waits = takePendingWaits();
		if (waits.length > 0) console.error(`waits under way when the case failed:\n${waits.join("\n")}`);
	});
});
