// Today's lookup and install answers told to a holder of version 1 (`answers-v1.ts`): what an install brings along is
// in the preview's warnings, each requirement in version 1's states, an install's outcome the first unsettled one; both
// are values of version 1's shapes. Pure functions.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { InstallAnswerV1, installAnswerV1, previewV1, SourcePreviewV1 } from "../answers-v1.ts";
import type { InstallAnswer, SourcePreview } from "../contract.ts";

const npm = (name: string, version: string) => ({ kind: "npm", name, version }) as const;

/** A source holding plugin acme.`name`, requiring `requires`. */
const source = (name: string, requires: Extract<SourcePreview, { kind: "ready" }>["plugins"][number]["requires"]) => ({
	source: `npm:${name}` as PluginSourceKey,
	label: `npm:${name}`,
	artifact: npm(name, "2.0.0"),
	pinned: false,
	plugins: [{ name: ids.plugin(`acme.${name}`), title: name, description: name, version: "2.0.0", requires }],
	warnings: [],
});

describe("a holder of version 1", () => {
	it("reads what comes with a lookup in its warnings, and each requirement as on, off or missing", () => {
		const names = ["added", "updated", "off-updated", "off", "missing"];
		const [added, updated, offUpdated, off, missing] = names.map((name) => ids.plugin(`acme.${name}`));
		const preview: SourcePreview = {
			kind: "ready",
			ticket: "t1",
			...source("asked", [
				{ name: added!, state: "added" },
				{ name: updated!, state: "updated" },
				{ name: offUpdated!, state: "updated" },
				{ name: off!, state: "off" },
				{ name: missing!, state: "missing" },
			]),
			with: [
				{ ...source("added", []), replaces: null },
				{ ...source("updated", []), replaces: npm("updated", "1.0.0") },
			],
			offered: [offUpdated!, off!],
			warnings: ["its own"],
		};
		const told = previewV1(preview);
		assert.equal(checkValue(SourcePreviewV1, told), undefined);
		assert.ok(told.kind === "ready");
		assert.deepEqual(
			told.plugins[0]?.requires.map(({ state }) => state),
			["missing", "on", "off", "off", "missing"],
		);
		assert.deepEqual(told.warnings, [
			"installs acme.added too, npm:added 2.0.0",
			"updates acme.updated too, npm:updated 2.0.0",
			"its own",
		]);
	});

	it("reads an install's outcome as the first one that isn't settled", () => {
		const { artifact, plugins: _plugins, warnings: _warnings, pinned: _pinned, ...asked } = source("asked", []);
		const answer: InstallAnswer = {
			kind: "installed",
			...asked,
			outcome: { kind: "installed", artifact },
			plugins: [ids.plugin("acme.asked")],
			with: [
				{
					source: "npm:added" as PluginSourceKey,
					label: "npm:added",
					outcome: { kind: "pending", why: "restart" },
					plugins: [ids.plugin("acme.added")],
				},
			],
			notes: ["npm:old no longer holds acme.gone: removed with its update"],
			rollout: { kind: "none" },
			switched: null,
			restartNeeded: true,
		};
		const told = installAnswerV1(answer);
		assert.equal(checkValue(InstallAnswerV1, told), undefined);
		assert.deepEqual(told.kind === "installed" && told.outcome, { kind: "pending", why: "restart" });
		const settled = installAnswerV1({ ...answer, with: [] });
		assert.deepEqual(settled.kind === "installed" && settled.outcome, answer.outcome);
	});
});
