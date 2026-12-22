// `pi.json`'s own rules (`src/config/pi-config.ts`): each reporter's part (one owner per pointer, judged on the entry's
// own layer and pointer, children owned with their parent), and the base's report of the port and the listen address
// against where the server listens.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConfigEntryReport } from "../../src/config/config-file.ts";
import { piConfigReport, reporterOwns } from "../../src/config/pi-config.ts";

const entry = (at: string, layer?: ConfigEntryReport["layer"]): ConfigEntryReport => ({
	at,
	...(layer === undefined ? {} : { layer }),
	status: "applied",
	text: "t",
});

describe("pi.json's reporters", () => {
	it("each own their part: the device policy's plugins section, the Pi's switches and sources, the kinds' fields", () => {
		assert.equal(reporterOwns("pi.plugin-policy", entry("/plugins/deny/3", "admin")), true, "children owned");
		assert.equal(reporterOwns("pi.plugin-policy", entry("/plugins/deny", "pi")), false, "another layer's");
		assert.equal(reporterOwns("pi.plugin-state", entry("/plugins/off", "pi")), true);
		assert.equal(reporterOwns("pi.plugin-sources", entry("/plugins/sources", "pi")), true);
		assert.equal(reporterOwns("pi.plugin-policy", entry("/plugins/sources", "pi")), false);
		assert.equal(reporterOwns("pi.things.policy-values", entry("/kinds/x.y")), true, "a waiting kind's row");
		assert.equal(reporterOwns("pi.things.policy", entry("/kinds/x.y")), false);
		assert.equal(reporterOwns("pi.things.policy", entry("/kinds/x.y/allow/0")), true);
		assert.equal(reporterOwns("pi.things.policy-values", entry("/kinds/x.y/value/machineFile")), true);
	});

	it("leave the port, the listen address, a Radius pin and every dropped key to the base, and nothing else", () => {
		assert.equal(reporterOwns("pi.config", entry("/port", "pi")), true);
		assert.equal(reporterOwns("pi.config", entry("/host", "pi")), true);
		assert.equal(reporterOwns("pi.config", entry("/colour", "pi")), true);
		assert.equal(reporterOwns("pi.config", entry("/plugins/off", "pi")), false);
		assert.equal(reporterOwns("acme.other", entry("/port")), false);
	});
});

describe("the base's report of pi.json", () => {
	const state = (value: { readonly port?: number; readonly host?: "127.0.0.1" | "0.0.0.0" }) => ({
		name: "pi.json",
		generation: 1,
		layers: {
			admin: { kind: "absent" } as const,
			pi: { kind: "read", value, sources: [] } as const,
		},
		problems: [],
	});
	const at = (port: number, host: "127.0.0.1" | "0.0.0.0" = "127.0.0.1") => ({ host, port });

	it("applies the port it listens on, says another applies at the next start, and reports dropped keys", () => {
		assert.deepEqual(piConfigReport(state({ port: 9000 }), [], at(9000)), [
			{ at: "/port", layer: "pi", status: "applied", effective: 9000, text: "the port" },
		]);
		assert.deepEqual(piConfigReport(state({ port: 9001 }), [{ at: "/x", text: "unknown key, ignored" }], at(9000)), [
			{ at: "/x", layer: "pi", status: "not-applied", text: "unknown key, ignored" },
			{
				at: "/port",
				layer: "pi",
				status: "next-start",
				effective: 9001,
				running: 9000,
				text: "the port, at the next start",
			},
		]);
		assert.deepEqual(piConfigReport(state({}), [], at(8799)), []);
	});

	it("applies the listen address it listens on, and says another applies at the next start", () => {
		assert.deepEqual(piConfigReport(state({ host: "0.0.0.0" }), [], at(9000, "0.0.0.0")), [
			{ at: "/host", layer: "pi", status: "applied", effective: "0.0.0.0", text: "the listen address" },
		]);
		assert.deepEqual(piConfigReport(state({ host: "0.0.0.0" }), [], at(9000)), [
			{
				at: "/host",
				layer: "pi",
				status: "next-start",
				effective: "0.0.0.0",
				running: "127.0.0.1",
				text: "the listen address, at the next start",
			},
		]);
		assert.deepEqual(piConfigReport(state({ host: "0.0.0.0" }), [], undefined), [
			{ at: "/host", layer: "pi", status: "applied", effective: "0.0.0.0", text: "the listen address" },
		]);
	});
});
