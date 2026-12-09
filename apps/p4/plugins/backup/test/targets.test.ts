// The backup target types (`targets.ts`): the registry keeps the first target type by plugin name, as machine types
// do; a choice opens only through a target type that is installed and with settings that fit its schema, checked at
// every open.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet, obj } from "@earendil-works/p4/v1";
import { BackupTargets, openChoice } from "../targets.ts";
import { withBackup } from "./backup-world.ts";

/** A target type named `folder`, from a plugin whose name comes before the backup plugin's. */
const earlier = {
	name: "pi.a-folder",
	facet: defineFacet((host) =>
		contribute(host, "a-folder", (self) =>
			self.contribute(BackupTargets, {
				type: "folder",
				label: { namespace: "a-folder", key: "label", params: [] },
				settings: obj({}),
				open: async () => ({ kind: "unreachable", message: { namespace: "a-folder", key: "never", params: [] } }),
				complete: async (settings) => settings,
				samePlace: () => true,
			}),
		),
	),
};

describe("the target types", () => {
	it("keep the first target type of a name by plugin name", async () => {
		await withBackup(
			async ({ t }) => {
				const folder = (await t.host.registry(BackupTargets, context)).value.get("folder")!;
				assert.deepEqual(folder.value.label, { namespace: "a-folder", key: "label", params: [] });
			},
			[earlier],
		);
	});
});

describe("opening a choice", () => {
	it("is invalid for a target type not installed and for settings that do not fit, at every open", async () => {
		await withBackup(async ({ t, machine, folder }) => {
			const types = (await t.host.registry(BackupTargets, context)).value;
			const keyOf = async (choice: { type: string; settings: unknown }) => {
				const opened = await openChoice(types, choice, context);
				return opened.kind === "open" ? "open" : `${opened.kind} ${opened.message.key}`;
			};
			assert.equal(await keyOf({ type: "s3", settings: {} }), "invalid noTargetType");
			assert.equal(await keyOf({ type: "folder", settings: { path: folder } }), "invalid badTargetSettings");
			assert.equal(await keyOf({ type: "folder", settings: { machine, path: folder } }), "open");
		});
	});
});
