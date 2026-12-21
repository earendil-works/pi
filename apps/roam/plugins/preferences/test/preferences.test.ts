// Personal preferences through Chord admission, live state and the persisted store.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	isChordError,
	plugin,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { world } from "../../../test/things/world.ts";
import { Preferences } from "../contract.server.ts";
import { MyPreferences, readPreferenceValue } from "../contract.ts";
import preferences from "../server.ts";

const LEO = { kind: "person", person: ids.person("leo"), name: "Leo" } as const;
const PAT = { kind: "person", person: ids.person("pat"), name: "Pat" } as const;
const testPlugin = plugin("test.preferences");
const old = testPlugin.preference("size", { version: 1, schema: str(), default: "small" });
const key = old.name;
const next = testPlugin.preference("size", {
	version: 2,
	schema: int({ min: 1, max: 3 }),
	default: 1,
	migrate: (value, from) => (from === 1 && value === "large" ? 3 : 1),
});
const v1 = defineFacet((_host, self) => self.contribute(Preferences, [old]));
const v2 = defineFacet((_host, self) => self.contribute(Preferences, [next]));
const withdrawn = defineFacet(() => {});

function facets(declaration = v1) {
	return [
		{ name: "preferences", facet: preferences },
		{ name: "test-preferences", facet: declaration },
	];
}

const rc = (version: number, value: unknown) => ({ version, value });

function refused(code: "forbidden" | "invalid") {
	return (error: unknown) => isChordError(error) && error.code === code;
}

describe("personal preferences", () => {
	it("reads a wire value only at the declared version and schema", () => {
		assert.equal(readPreferenceValue(next, rc(2, 3)), 3);
		assert.equal(readPreferenceValue(next, rc(1, 3)), 1);
		assert.equal(readPreferenceValue(next, rc(3, 3)), 1);
		assert.equal(readPreferenceValue(next, rc(2, "large")), 1);
		assert.equal(readPreferenceValue(next, rc(2, 4)), 1);
	});

	it("uses the declared default, validates writes, and shares changes with the same person only, across restarts", async () => {
		const first = await world(context, facets());
		try {
			await first.host.root(
				async (leo) => {
					const mine = await leo.get(MyPreferences, { key });
					assert.deepEqual(mine.current.value, rc(1, "small"));
					await first.host.root(
						async (otherSignIn) => {
							const writer = await otherSignIn.get(MyPreferences, { key });
							await assert.rejects(writer.set(rc(1, 2), otherSignIn), refused("invalid"));
							await assert.rejects(writer.set(rc(2, "large"), otherSignIn), refused("invalid"));
							assert.deepEqual(writer.current.value, rc(1, "small"));
							await writer.set(rc(1, "large"), otherSignIn);
						},
						context,
						{ principal: LEO },
					);
					assert.deepEqual(await until(mine.current, ({ value }) => value === "large", leo), rc(1, "large"));
				},
				context,
				{ principal: LEO },
			);
			await first.host.root(
				async (pat) => {
					assert.deepEqual((await pat.get(MyPreferences, { key })).current.value, rc(1, "small"));
				},
				context,
				{ principal: PAT },
			);
			await assert.rejects(
				first.host.root((worker) => worker.get(MyPreferences, { key }), context, {
					principal: { kind: "worker", session: ids.session("s1") },
				}),
				refused("forbidden"),
			);
			await assert.rejects(first.host.get(MyPreferences, { key }, context), refused("forbidden"));
			await first.stop(context);
			const restarted = await world(context, facets(), { at: first.path });
			try {
				await restarted.host.root(
					async (leo) => {
						assert.deepEqual((await leo.get(MyPreferences, { key })).current.value, rc(1, "large"));
					},
					context,
					{ principal: LEO },
				);
			} finally {
				await restarted.close(context);
			}
		} finally {
			await first.close(context);
		}
	});

	it("rejects a malformed declaration without disabling other preferences", async () => {
		const malformed = testPlugin.preference("invalid", { version: 1, schema: str({ pattern: "[" }), default: "x" });
		const declaration = defineFacet((_host, self) => self.contribute(Preferences, [malformed, old]));
		const pi = await world(context, facets(declaration));
		try {
			await pi.host.root(
				async (leo) => {
					assert.deepEqual((await leo.get(MyPreferences, { key: malformed.name })).current.value, rc(0, null));
					const mine = await leo.get(MyPreferences, { key });
					await mine.set(rc(1, "large"), leo);
					assert.deepEqual(mine.current.value, rc(1, "large"));
				},
				context,
				{ principal: LEO },
			);
		} finally {
			await pi.close(context);
		}
	});

	it("ignores a withdrawn declaration without deleting its row, migrates on read, and refuses old writers", async () => {
		const pi = await world(context, facets());
		try {
			await pi.host.root(
				async (leo) => {
					const mine = await leo.get(MyPreferences, { key });
					await mine.set(rc(1, "large"), leo);
					await pi.reload("test-preferences", context, withdrawn);
					assert.deepEqual(await until(mine.current, ({ version }) => version === 0, leo), rc(0, null));
					await assert.rejects(mine.set(rc(1, "small"), leo), refused("invalid"));
					await pi.reload("test-preferences", context, v2);
					assert.deepEqual(await until(mine.current, ({ version }) => version === 2, leo), rc(2, 3));
					await assert.rejects(mine.set(rc(1, "small"), leo), refused("invalid"));
					await pi.reload("test-preferences", context, v1);
					assert.deepEqual(await until(mine.current, ({ version }) => version === 1, leo), rc(1, "large"));
					await pi.reload("test-preferences", context, v2);
					await mine.set(rc(2, 2), leo);
					await pi.reload("test-preferences", context, v1);
					assert.deepEqual(await until(mine.current, ({ version }) => version === 1, leo), rc(1, "small"));
					await assert.rejects(mine.set(rc(1, "small"), leo), refused("invalid"));
					await pi.reload("test-preferences", context, v2);
					assert.deepEqual(await until(mine.current, ({ version }) => version === 2, leo), rc(2, 2));
				},
				context,
				{ principal: LEO },
			);
			assert.deepEqual(pi.errors, []);
		} finally {
			await pi.close(context);
		}
	});
});
