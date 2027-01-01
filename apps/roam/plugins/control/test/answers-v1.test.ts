// Today's answers told to a holder of version 1 (`answers-v1.ts`): what an install brings along is in the preview's
// warnings, each requirement in version 1's states, an install's outcome the first unsettled one, an update that asks a
// refusal, a plugin's lacking requirements their names; all are values of version 1's shapes. Pure functions.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	detailsV1,
	InstallAnswerV1,
	installAnswerV1,
	PluginDetailsV1,
	previewV1,
	SourcePreviewV1,
	updateV1,
} from "../answers-v1.ts";
import { type InstallAnswer, type SourcePreview, SourcesChanged } from "../contract.ts";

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
			replaces: null,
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

	it("reads an update that needs a yes as refused, saying what it would do, and a plugin's lacking requirements by name", () => {
		const { artifact, ...asked } = source("asked", []);
		const told = updateV1({
			kind: "asks",
			why: "its update also installs acme.added and updates acme.updated",
			preview: {
				kind: "ready",
				ticket: "t1",
				...asked,
				artifact,
				replaces: npm("asked", "1.0.0"),
				with: [
					{ ...source("added", []), replaces: null },
					{ ...source("updated", []), replaces: npm("updated", "1.0.0") },
				],
				offered: [],
			},
		});
		assert.equal(checkValue(SourcesChanged, told), undefined);
		assert.deepEqual(told.sources[0]?.outcome, {
			kind: "refused",
			why: "its update also installs acme.added and updates acme.updated: reload the page, then update it there",
		});
		const details = detailsV1({
			warnings: [],
			requires: [ids.plugin("acme.b")],
			lacking: [{ plugin: ids.plugin("acme.b"), state: "missing", source: null, atLeast: null }],
			neededBy: [],
			docs: { readme: true, changelog: false },
			folder: "/plugins/a",
			writtenFor: { version: "1.12.0", by: "none", names: null },
		});
		assert.equal(checkValue(PluginDetailsV1, details), undefined);
		assert.deepEqual(details.needs, ["acme.b"]);
	});
});
