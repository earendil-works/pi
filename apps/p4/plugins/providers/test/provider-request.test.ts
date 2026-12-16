// One request's configured headers (`provider-request.ts`): plain ones as typed, an owner's "$NAME" or "!command"
// header value stored before such values were unsupported a problem naming its header, never its value; the refusal of
// a key's or a header's problem is `pi.providers.value-unsupported`, its text saying which.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { ModelProviderV2 } from "../contract.ts";
import { configuredHeaders, problemRefusal } from "../provider-request.ts";

describe("configured headers", () => {
	it("are the plain ones as typed; an owner's value is the first problem, by its header's name alone", () => {
		assert.deepEqual(configuredHeaders([{ name: "X-Plain", kind: "plain", value: "$$p" }]), {
			kind: "headers",
			headers: { "X-Plain": "$$p" },
		});
		assert.deepEqual(
			configuredHeaders([
				{ name: "X-Plain", kind: "plain", value: "p" },
				{ name: "X-Token", kind: "config-value", value: "$TOKEN" },
				{ name: "X-Other", kind: "config-value", value: "!pass show other" },
			]),
			{ kind: "problem", problem: { in: "header", header: "X-Token", kind: "unsupported" } },
		);
	});
});

describe("a problem's refusal", () => {
	it("is value-unsupported, saying the key or the header", () => {
		const thing = ids.thing("p", ModelProviderV2);
		const key = problemRefusal(thing, { in: "key", kind: "unsupported" });
		assert.equal(key.code, "pi.providers.value-unsupported");
		assert.equal(key.message.includes("$"), false, "no value in the log line");
		const header = problemRefusal(thing, { in: "header", header: "X-Token", kind: "unsupported" });
		assert.equal(header.code, "pi.providers.value-unsupported");
		assert.deepEqual(header.details, {
			message: { namespace: "pi.providers", key: "headerUnsupported", params: ["X-Token"] },
		});
	});
});
