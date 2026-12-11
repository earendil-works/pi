// The prompt plugin on the server: the instructions kind (`thingServer`: the things layer admits every caller) over
// the store's documents. A caller's object pins its thing's document and reads the text live; `set` writes it; a
// make's input is the first text; the value goes with the thing. The AGENTS.md files kind, the same way over its own
// store: its switches read live, `set` writes those given, a make's input the first ones, gone with the thing (the
// plugin's one thing in Pi is fixed; nearer ones people make can go). And the AGENTS.md files a location gives, for the
// kind's Settings part (`agents-files-object.ts`): the server's own machine read through an environment of the facet's.
// The skills kind, the same way over its store; and the skills a location gives (`skills-object.ts`), for the skills
// part on a session's worker, the kind's Settings part and the `@` source.

import { defineFacet } from "@earendil-works/p4/v1";
import { NodeExecutionEnv, thingServer } from "@earendil-works/p4/v1/server";
import { serveAgentsFilesList } from "./agents-files-object.ts";
import { AgentsFilesStore, serveAgentsFilesStore } from "./agents-files-store.ts";
import { AgentsFilesKind, InstructionsKind, SkillsKind } from "./contract.ts";
import { serveSkillsList } from "./skills-object.ts";
import { SkillsStore, serveSkillsStore } from "./skills-store.ts";
import { PromptStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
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
		implement: ({ thing, self }) => {
			const store = self.get(AgentsFilesStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			return {
				serverGlobal: () => self.derive([value], ([switches]) => switches.serverGlobal),
				machineGlobal: () => self.derive([value], ([switches]) => switches.machineGlobal),
				workingFolder: () => self.derive([value], ([switches]) => switches.workingFolder),
				set: (switches, ctx) => store.set({ thing, switches }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (Object.values(input).every((on) => on === undefined)) return;
			await (await ctx.get(AgentsFilesStore, {})).set({ thing, switches: input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AgentsFilesStore, {})).clear({ thing }, ctx);
		},
	});
	// Reads only files by their full paths: its working folder is never used.
	serveAgentsFilesList(host, new NodeExecutionEnv({ cwd: "/" }));
	serveSkillsStore(host);
	thingServer(host, SkillsKind, {
		implement: ({ thing, self }) => {
			const store = self.get(SkillsStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			return {
				user: () => self.derive([value], ([switches]) => switches.user),
				project: () => self.derive([value], ([switches]) => switches.project),
				set: (switches, ctx) => store.set({ thing, switches }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (input.user === undefined && input.project === undefined) return;
			await (await ctx.get(SkillsStore, {})).set({ thing, switches: input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(SkillsStore, {})).clear({ thing }, ctx);
		},
	});
	serveSkillsList(host);
});
