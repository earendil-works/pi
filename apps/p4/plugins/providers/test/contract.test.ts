// The model provider interface and its built-in kinds (`contract.ts`; target §7): one kind per built-in provider,
// `pi.providers.<id>`, each implementing `pi.providers.model-provider` with the interface's members and ticks (`info`
// plain; Use for agents giving `authorize`, Manage for people giving `signInAgain`) and its own plain `source` only
// (version 2), made by people only, with the make input `{ attempt }`; no kind is named like the interface. The
// plugin's own ids are brands named `pi.providers.<noun>`, so another plugin's id of the same noun (backup's device id)
// never passes for one of them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Brand, memberNames } from "@earendil-works/p4/v1";
import {
	type AttemptId,
	BUILT_IN_MODEL_PROVIDERS,
	type FlowName,
	type ModelId,
	ModelProviderV1,
	type PromptId,
	type ProviderTypeId,
} from "../contract.ts";
import { BUILT_IN_PROVIDERS } from "../kinds.ts";
import type { DeviceId } from "../own.server.ts";

describe("the built-in kinds", () => {
	it("are one per built-in provider, named pi.providers.<id>, none named like the interface", () => {
		assert.deepEqual(
			BUILT_IN_MODEL_PROVIDERS.map(({ name }) => name),
			BUILT_IN_PROVIDERS.map(({ providerType }) => `pi.providers.${providerType}`),
		);
		assert.ok(BUILT_IN_MODEL_PROVIDERS.every(({ name }) => name !== ModelProviderV1.name));
	});

	it("each implements the interface with its members and ticks and its own plain source only, made by people from Editor", () => {
		for (const Kind of BUILT_IN_MODEL_PROVIDERS) {
			assert.equal(Kind.info.interface?.name, ModelProviderV1.name);
			assert.equal(Kind.contract.version, 2);
			assert.deepEqual(Kind.info.make, { atLeast: { people: "editor", agents: "editor" }, for: "people" });
			const face = memberNames(ModelProviderV1.contract);
			assert.deepEqual(memberNames(Kind.contract), { ...face, state: [...face.state, "source"] });
			assert.deepEqual(Kind.info.for, { read: "people", use: "agents", manage: "people" });
			assert.deepEqual(
				[
					Kind.info.atLeast.read?.people.rung,
					Kind.info.atLeast.use?.agents.rung,
					Kind.info.atLeast.manage?.people.rung,
				],
				["viewer", "viewer", "admin"],
			);
		}
	});
});

describe("the plugin's own ids", () => {
	it("are brands of their own, named pi.providers.<noun>: another plugin's id of the same noun passes for none (type checks; never run)", () => {
		// The backup plugin's device id, as it brands it (its own name, not in its contract).
		type BackupDeviceId = Brand<string, "pi.backup.device">;
		const check = (device: DeviceId, backup: BackupDeviceId, other: Brand<string, "note">) => {
			// @ts-expect-error the providers' device id is no backup device id
			const asBackup: BackupDeviceId = device;
			// @ts-expect-error a backup device id is no providers' device id
			const asProviders: DeviceId = backup;
			// @ts-expect-error another plugin's brand is no model id
			const model: ModelId = other;
			// @ts-expect-error nor a pi-ai provider's id
			const providerType: ProviderTypeId = other;
			// @ts-expect-error nor an attempt's
			const attempt: AttemptId = other;
			// @ts-expect-error nor a flow's name
			const flow: FlowName = other;
			// @ts-expect-error nor a question's id
			const prompt: PromptId = other;
			return [asBackup, asProviders, model, providerType, attempt, flow, prompt];
		};
		assert.equal(typeof check, "function");
	});
});
