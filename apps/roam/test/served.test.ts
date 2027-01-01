// What of a release's served contracts is gone (`scripts/contracts/served.ts`): per host, by the providers its facets set
// up, never by what a file exports.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type ServedNow, type ServedOn, servedBreaks } from "../scripts/contracts/served.ts";

const NOTHING: ServedOn = { objects: {}, registries: {} };
const on = (part: Partial<ServedNow>): ServedNow => ({ server: NOTHING, worker: NOTHING, web: NOTHING, ...part });
/** Everything the cases name is asked for. */
const ASKED = new Set(["a.b", "a.files", "a.rules"]);
const registries = (named: ServedOn["registries"]): ServedOn => ({ objects: {}, registries: named });

it("a version served then is served now on the same host, by the same fingerprint", () => {
	const then = on({ server: { objects: { "a.b": { 1: "one", 2: "two" } }, registries: {} } });
	assert.deepEqual(servedBreaks(then, then, ASKED), []);
	const more = { objects: { "a.b": { 1: "one", 2: "two", 3: "three" } }, registries: {} };
	assert.deepEqual(servedBreaks(then, on({ server: more }), ASKED), []);
	assert.deepEqual(servedBreaks(then, on({ worker: more }), ASKED), [
		"a.b v1 (one) has no provider on the server any more",
		"a.b v2 (two) has no provider on the server any more",
	]);
	const edited = { objects: { "a.b": { 1: "one", 2: "edited" } }, registries: {} };
	assert.deepEqual(servedBreaks(then, on({ server: edited }), ASKED), [
		"a.b v2 (two) has no provider on the server any more",
	]);
});

it("a registry keeps its provider on every host it had one, for who contributes too", () => {
	const then = on({
		server: registries({ "a.files": { 1: "entries" } }),
		web: registries({ "a.files": { 1: "entries" } }),
	});
	assert.deepEqual(
		servedBreaks(then, on({ server: registries({ "a.files": { 1: "entries", 2: "entries" } }) }), ASKED),
		["registry a.files v1 has no provider on the web any more"],
	);
	const readers = registries({ "a.files": { 1: "readers", 2: "entries" } });
	assert.deepEqual(servedBreaks(then, on({ server: readers, web: then.web }), ASKED), [
		"registry a.files v1 takes no entries on the server any more: map them (`contribution`)",
	]);
	const given = on({ server: registries({ "a.rules": { 1: "readers" } }) });
	assert.deepEqual(servedBreaks(given, given, ASKED), []);
	assert.deepEqual(servedBreaks(given, on({}), new Set()), [], "nobody outside asks for it");
});
