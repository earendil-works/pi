// The tally kind's version 2: one version more in its chain, its new tick for people giving `reset`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ticksOf } from "@earendil-works/pi-roam/v1";
import { TallyKind } from "../contract-v2.ts";

it("adds the Reset tick, giving reset, in a second version", () => {
	assert.equal(TallyKind.info.versions.length, 2);
	assert.deepEqual(ticksOf(TallyKind.contract).find(({ name }) => name === "clear")?.gives, ["reset"]);
});
