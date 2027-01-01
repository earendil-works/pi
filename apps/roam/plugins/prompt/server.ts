// The prompt plugin on the server: its kinds over their stores, and the lists of what a location gives.
// The things layer admits every caller. The plugin's one AGENTS.md files thing in Pi is fixed; nearer ones can go.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { manageValue, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { NodeExecutionEnv, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveManage, serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveAgentsFilesList } from "./agents-files-object.ts";
import { AgentsFilesStore, ALL_ON, serveAgentsFilesStore } from "./agents-files-store.ts";
import {
	AgentsFilesKind,
	INSTRUCTIONS_SWITCHES,
	InstructionsKind,
	InstructionsToolsKind,
	SWITCHES,
} from "./contract.ts";
import { promptPlugin } from "./plugin.ts";
import { serveSkillsList } from "./skills-object.ts";
import { PromptStore, serveStore } from "./store.ts";
import { switchesPolicy } from "./switches-policy.ts";
import { serveSwitchesKinds } from "./switches-store.ts";
import { serveTemplatesList } from "./templates-object.ts";

/** The instructions tools' switches, a value per thing (`switchesValue`). */
const InstructionsToolSwitches = promptPlugin.thingValue(
	InstructionsToolsKind,
	"instructions-tools-switches",
	switchesValue(INSTRUCTIONS_SWITCHES),
);

/** Whether agents in an AGENTS.md files thing's place can change it, a value per thing. */
const AgentsFilesManage = promptPlugin.thingValue(AgentsFilesKind, "agents-files-manage", manageValue);

export default defineFacet((host) => {
	serveToolSwitches(host, InstructionsToolsKind, INSTRUCTIONS_SWITCHES, InstructionsToolSwitches);
	serveStore(host);
	thingServer(host, InstructionsKind, {
		implement: ({ thing, self }) => {
			const store = self.get(PromptStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.instructions.at(thing);
			return {
				text: () => self.derive([value], ([{ text }]) => text),
				set: ({ text }, ctx) => store.set({ thing, text }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (input.text === undefined) return;
			await (await ctx.get(PromptStore, {})).set({ thing, text: input.text }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(PromptStore, {})).clear({ thing }, ctx);
		},
	});
	serveAgentsFilesStore(host);
	thingServer(host, AgentsFilesKind, {
		values: [AgentsFilesManage],
		// Version 2 only added the switch whether agents here can change it: nothing to map.
		accepts: { 1: {} },
		implement: ({ thing, self }) => {
			const store = self.get(AgentsFilesStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			return {
				serverGlobal: () => self.derive([value], ([switches]) => switches.serverGlobal),
				machineGlobal: () => self.derive([value], ([switches]) => switches.machineGlobal),
				workingFolder: () => self.derive([value], ([switches]) => switches.workingFolder),
				set: (switches, ctx) => store.set({ thing, switches }, ctx),
				...serveManage(AgentsFilesManage.at(self, thing)),
			};
		},
		making: async ({ thing, input }, ctx) => {
			const { disabled, ...switches } = input;
			if (disabled !== undefined) await AgentsFilesManage.start(thing, disabled, ctx);
			if (Object.values(switches).every((on) => on === undefined)) return;
			await (await ctx.get(AgentsFilesStore, {})).set({ thing, switches }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AgentsFilesStore, {})).clear({ thing }, ctx);
		},
		policy: switchesPolicy(
			SWITCHES,
			async (thing, ctx) => (await (await ctx.get(AgentsFilesStore, {})).switches.get(thing, ctx)) ?? ALL_ON,
			async (thing, switches, ctx) => (await ctx.get(AgentsFilesStore, {})).set({ thing, switches }, ctx),
		),
	});
	// Reads only files by their full paths: its working folder is never used.
	serveAgentsFilesList(host, new NodeExecutionEnv({ cwd: "/" }));
	serveSwitchesKinds(host);
	serveSkillsList(host);
	serveTemplatesList(host);
});
