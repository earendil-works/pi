// Request declarations qualify names, validate and fingerprint schemas, and read older values through migrations.

import assert from "node:assert/strict";
import { test } from "node:test";
import { bool, int, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { custom, first, majority } from "../../src/things/request-rules.ts";
import { defineRequest } from "../../src/things/request-type.ts";

const name = "test.requests.poll";
const base = {
	version: 1,
	input: obj({ question: str() }),
	answeredBy: { atLeast: "participant" },
} as const;

test("plugin.request qualifies the name and checks the short name", () => {
	const requests = plugin("test.requests");
	const type = requests.request("poll", base);
	assert.equal(type.name, name);
	assert.deepEqual(type.inputAt({ question: "Proceed?" }), { question: "Proceed?" });
	assert.throws(() => requests.request("poll.name", base), /is no short name/);
});

test("defineRequest applies defaults, fingerprints schemas, and validates values", () => {
	const type = defineRequest(name, { ...base, title: "Poll" });
	assert.equal(type.atLeast, "participant");
	assert.equal(type.lasts, 7 * 86_400_000);
	assert.equal(type.tally, "always");
	const input = type.inputAt({ question: "Proceed?" });
	assert.deepEqual(input, { question: "Proceed?" });
	assert.equal(type.describeInput(input), "Poll");
	assert.deepEqual(type.ruleFor(input), first());
	assert.deepEqual(type.answerAt({}), {});
	assert.equal(type.fingerprint, defineRequest(name, { ...base, input: obj({ question: str() }) }).fingerprint);
	assert.notEqual(type.fingerprint, defineRequest(name, { ...base, answer: obj({ vote: bool() }) }).fingerprint);
	assert.throws(() => type.inputAt({ question: 1 }), /invalid input/);
	assert.throws(() => type.inputAt(undefined), /must be JSON/);
	assert.throws(() => type.answerAt({ vote: true }), /invalid answer/);
});

test("defineRequest refuses invalid declarations", () => {
	assert.throws(() => defineRequest(name, { ...base, version: 0 }), /positive request version/);
	assert.throws(() => defineRequest(name, { ...base, version: 2 }), /needs request migrations/);
	assert.throws(() => defineRequest(name, { ...base, lasts: 0 }), /request lifetime/);
});

test("a request type reads older inputs and answers and migrates a frozen majority field", () => {
	const type = defineRequest(name, {
		...base,
		version: 2,
		answer: obj({ vote: bool() }),
		resolve: majority("vote"),
		migrate: {
			input: (old) => ({ question: (old as { text: string }).text }),
			answer: (old) => ({ vote: (old as { choice: boolean }).choice }),
			majorityField: (field) => (field === "choice" ? "vote" : field),
		},
	});
	const input = type.inputAt({ text: "Proceed?" }, 1);
	assert.deepEqual(input, { question: "Proceed?" });
	assert.deepEqual(type.answerAt({ choice: false }, 1), { vote: false });
	assert.deepEqual(type.ruleAt(input, majority("choice"), 1), majority("vote"));
	assert.deepEqual(type.ruleAt(input, first(), 1), first());
	assert.throws(() => type.inputAt(input, 3), /cannot read input version 3/);
});

test("a custom rule stores only its tag and checks the callback's result", () => {
	const type = defineRequest(name, {
		...base,
		resolve: custom(({ expired }) => (expired ? 0 : undefined), int({ min: 1 })),
	});
	const input = type.inputAt({ question: "Proceed?" });
	const rule = type.ruleFor(input);
	assert.deepEqual(rule, { kind: "custom" });
	const tally = { addressees: [], responses: [], expired: false };
	assert.equal(type.decide(input, rule, tally), undefined);
	assert.throws(() => type.decide(input, rule, { ...tally, expired: true }), /invalid result/);
});
