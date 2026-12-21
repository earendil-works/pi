// The OS policy stores (`src/config/os-policy.ts`): an XML plist's top level parsed by the plist DTD (a `Policy` string
// with entities, absent positively, another kind refused, nested `Policy` keys ignored, a root that is no dictionary
// refused); `plutil`'s real conversion on macOS; the registry script's answers.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { managedPolicy, plistTopLevel, registryAnswer } from "../../src/config/os-policy.ts";
import { NODE_IO } from "../../src/config/walk.ts";

const plist = (body: string) =>
	`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${body}\n</plist>\n`;

describe("a plist's top level", () => {
	it("gives a Policy string with its entities decoded", () => {
		const top = plistTopLevel(plist('<dict><key>Policy</key><string>{"a":"&lt;&amp;&#65;&#x42;"}</string></dict>'));
		assert.deepEqual(top?.get("Policy"), { kind: "string", text: '{"a":"<&AB"}' });
	});

	it("has no Policy when the key is absent, and skips nested keys named Policy", () => {
		const top = plistTopLevel(
			plist("<dict><key>Other</key><dict><key>Policy</key><string>x</string></dict><key>On</key><true/></dict>"),
		);
		assert.equal(top?.get("Policy"), undefined);
		assert.deepEqual(top?.get("On"), { kind: "other" });
	});

	it("tells a Policy of another kind apart, and refuses a root that is no dictionary", () => {
		assert.deepEqual(plistTopLevel(plist("<dict><key>Policy</key><dict/></dict>"))?.get("Policy"), { kind: "other" });
		assert.equal(plistTopLevel(plist("<array><string>x</string></array>")), undefined);
	});
});

describe("managed preferences", () => {
	it(
		"are converted by plutil from their bytes, data and dates included; a broken plist is unreadable",
		{ skip: process.platform !== "darwin" && "plutil is macOS's" },
		async (t) => {
			const dir = await mkdtemp(join(tmpdir(), "pi-roam-plist-"));
			t.after(() => rm(dir, { recursive: true, force: true }));
			const file = join(dir, "p.plist");
			execFileSync("/usr/bin/plutil", ["-create", "binary1", file]);
			execFileSync("/usr/bin/plutil", ["-insert", "Policy", "-string", '{"kinds":{}}', file]);
			execFileSync("/usr/bin/plutil", ["-insert", "When", "-date", "2026-01-01T00:00:00Z", file]);
			execFileSync("/usr/bin/plutil", ["-insert", "Blob", "-data", "AAEC", file]);
			assert.deepEqual(await managedPolicy(await readFile(file), NODE_IO), { kind: "text", text: '{"kinds":{}}' });
			assert.deepEqual(await managedPolicy(new TextEncoder().encode("not a plist"), NODE_IO), {
				kind: "unreadable",
				text: "the managed preferences don't parse",
			});
		},
	);
});

describe("the registry's answer", () => {
	it("is absent without the key or the value, the text of a REG_SZ, refused for another kind or bad output", () => {
		assert.deepEqual(registryAnswer('{"key":false}'), { kind: "absent" });
		assert.deepEqual(registryAnswer('{"value":false}\r\n'), { kind: "absent" });
		assert.deepEqual(registryAnswer('{"kind":"String","text":"{}"}'), { kind: "text", text: "{}" });
		assert.deepEqual(registryAnswer('{"kind":"ExpandString"}'), {
			kind: "unreadable",
			text: "Policy must be a REG_SZ",
		});
		assert.deepEqual(registryAnswer("garbage"), { kind: "unreadable", text: "the registry could not be read" });
	});
});
