// The model provider interface and its built-in kinds (`contract.ts`; target §7): one kind per built-in provider,
// `pi.providers.<id>`, each implementing version 5 of `pi.providers.model-provider` with the interface's members and
// ticks (`info`, `models`, `modelsRefreshedAt` and `promptCache` plain; Use for agents giving `authorize`, Manage for
// people giving `signInAgain`, `refreshModels` and `setPromptCache`), its own plain `source` and `problem`, and its
// configuration (Configure, Admin's for all, giving `config`, `model` and the setters; Sign in, Admin's for people,
// giving `signInAt`), at version 9, made by people with the make input `{ attempt? }`. Version 5 of the interface
// loads with its mapping of version 4's `authorize` arguments. The compatible kind has the same members and ticks. The provider and sign-in ids have their
// own brands, so another plugin's id of the same noun (backup's device id) never passes for one of them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Brand, memberNames } from "@earendil-works/pi-roam/v1";
import type { AttemptId, FlowName, PromptId } from "@earendil-works/pi-roam/v1/auth";
import {
	builtInModelProviders,
	CompatibleKind,
	type ModelId,
	ModelProviderV2,
	ModelProviderV4,
	ModelProviderV5,
	type ProviderTypeId,
} from "../contract.ts";
import { BUILT_IN_PROVIDERS } from "../kinds.ts";
import type { DeviceId } from "../own.server.ts";

describe("the built-in kinds", () => {
	it("are one per built-in provider, named pi.providers.<id>, none named like the interface", () => {
		assert.deepEqual(
			builtInModelProviders().map(({ name }) => name),
			BUILT_IN_PROVIDERS.map(({ providerType }) => `pi.providers.${providerType}`),
		);
		assert.ok(builtInModelProviders().every(({ name }) => name !== ModelProviderV2.name));
	});

	it("each implements the interface with its members and ticks, its own plain source and problem and its configuration, made by people from Editor", () => {
		for (const Kind of builtInModelProviders()) {
			assert.equal(Kind.info.interface?.name, ModelProviderV5.name);
			assert.equal(Kind.info.interface?.version, 5);
			assert.equal(Kind.contract.version, 9);
			assert.deepEqual(Kind.info.make, { atLeast: { people: "editor", agents: "editor" }, for: "people" });
			const face = memberNames(ModelProviderV5.contract);
			const own = memberNames(Kind.contract);
			assert.deepEqual(own.state.toSorted(), [...face.state, "source", "problem", "config"].toSorted());
			assert.deepEqual(
				own.methods.toSorted(),
				[
					...face.methods,
					"model",
					"setConnection",
					"setHeader",
					"setModel",
					"setOverride",
					"replaceConfig",
					"signInAt",
				].toSorted(),
			);
			assert.deepEqual(Kind.info.for, {
				read: "people",
				use: "agents",
				manage: "people",
				configure: "all",
				signIn: "people",
			});
			assert.deepEqual(
				[
					Kind.info.atLeast.read?.people.rung,
					Kind.info.atLeast.use?.agents.rung,
					Kind.info.atLeast.manage?.people.rung,
					Kind.info.atLeast.configure?.people.rung,
					Kind.info.atLeast.configure?.agents.rung,
					Kind.info.atLeast.signIn?.people.rung,
				],
				["viewer", "viewer", "admin", "admin", "admin", "admin"],
			);
		}
	});

	it("leave the compatible kind as configurable as they are: the same members and ticks at its version 1", () => {
		const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;
		assert.equal(CompatibleKind.name, "pi.providers.compatible");
		assert.equal(CompatibleKind.info.interface?.version, 5);
		assert.equal(CompatibleKind.contract.version, 2);
		const own = memberNames(CompatibleKind.contract);
		const builtIn = memberNames(Anthropic.contract);
		assert.deepEqual(
			{ state: own.state.toSorted(), methods: own.methods.toSorted() },
			{ state: builtIn.state.toSorted(), methods: builtIn.methods.toSorted() },
		);
		assert.deepEqual(CompatibleKind.info.for, Anthropic.info.for);
	});

	it("are made on version 5 of the interface, which maps version 4's authorize arguments as they are", () => {
		assert.equal(ModelProviderV5.version, 5);
		assert.equal(ModelProviderV5.step?.previous, ModelProviderV4);
	});
});

describe("provider and sign-in ids", () => {
	it("have their own brands: another plugin's id of the same noun passes for none (type checks; never run)", () => {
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
