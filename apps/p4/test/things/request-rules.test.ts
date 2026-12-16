// Request rules distinguish answers from declines and keep the original majority threshold.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { PersonId } from "../../src/api/v1/shared/ids.ts";
import {
	everyone,
	first,
	majority,
	quorum,
	type RequestTally,
	resolveRequest,
} from "../../src/things/request-rules.ts";

const alice = "alice" as PersonId;
const bob = "bob" as PersonId;
const chris = "chris" as PersonId;

function tally(responses: RequestTally["responses"], addressees = [alice, bob, chris]): RequestTally {
	return { addressees, responses, expired: false };
}

const no = { kind: "answer", person: alice, answer: { vote: false } } as const;
const abstain = { kind: "decline", person: bob } as const;

test("first distinguishes a No answer from declining the request", () => {
	assert.equal(resolveRequest(first(), tally([])), undefined);
	assert.deepEqual(resolveRequest(first(), tally([no])), { kind: "resolved", result: { vote: false } });
	assert.deepEqual(resolveRequest(first(), tally([{ ...abstain, why: "Not mine to decide" }])), {
		kind: "declined",
		by: bob,
		why: "Not mine to decide",
	});
});

test("everyone counts a decline as a response, but quorum counts only answers", () => {
	const bothResponded = tally([no, abstain], [alice, bob]);
	assert.equal(resolveRequest(quorum(2), bothResponded), undefined);
	assert.deepEqual(resolveRequest(quorum(1), bothResponded), { kind: "resolved", result: { answered: 1 } });
	assert.deepEqual(resolveRequest(everyone(), bothResponded), { kind: "resolved", result: { answered: 1 } });
});

test("a No vote and an abstention leave a majority possible until the third person responds", () => {
	const rule = majority("vote");
	assert.equal(resolveRequest(rule, tally([no, abstain])), undefined);
	assert.deepEqual(resolveRequest(rule, tally([no, abstain, { ...no, person: chris }])), {
		kind: "resolved",
		result: { value: false, count: 2 },
	});
	assert.deepEqual(resolveRequest(rule, tally([no, abstain, { ...no, person: chris, answer: { vote: true } }])), {
		kind: "resolved",
		result: { value: null },
	});
});

test("removing an original recipient does not lower the majority threshold", () => {
	const rule = majority("vote");
	const votes = [no, { ...no, person: bob }];
	assert.equal(resolveRequest(rule, { ...tally(votes), removed: 1 }), undefined);
	assert.deepEqual(resolveRequest(rule, { ...tally([...votes, { ...no, person: chris }]), removed: 1 }), {
		kind: "resolved",
		result: { value: false, count: 3 },
	});
});
