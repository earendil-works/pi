// The stores of the prompt plugin's kinds with a user and a project switch (`SkillsStore`, `pi.prompt.skills-store`;
// `TemplatesStore`, `pi.prompt.templates-store`), and both kinds served over them (`serveSwitchesKinds`):
// each thing's switches, one keyed document per thing (the key is the thing's id), all on until first written. Never
// listed, sorted or searched, so a document, not a table: read by key, loaded while held, a write one stored change. A
// store checks no caller (the things layer admits). Server only.

import {
	bool,
	type Ctx,
	type FacetHost,
	keyed,
	method,
	obj,
	opt,
	type P4Principal,
	type Self,
	type Static,
	ThingId,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { SkillsKind, TemplatesKind } from "./contract.ts";
import { promptPlugin } from "./plugin.ts";

/** A thing's two switches (`SkillsSwitches`, `TemplatesSwitches`). */
const Switches = obj({ user: bool(), project: bool() });

/** Some of a thing's switches: those left out stay. */
const SomeSwitches = obj({ user: opt(bool()), project: opt(bool()) });

/** The store of one kind's things' switches, by its short name (the document's; with `-store`, the store's). */
function switchesStore<const S extends string>(short: S) {
	const documents = promptPlugin.document(short, {
		schema: Switches,
		version: 1,
		keyed: true,
		persist: true,
		initial: () => ({ user: true, project: true }),
		// Two booleans: each write stores the whole value as a new base, so only the latest is kept and a load replays
		// nothing.
		checkpointWhen: () => true,
	});
	const Store = promptPlugin.local(`${short}-store`, {
		version: 1,
		params: {},
		members: {
			/** Thing `key`'s switches: `get` answers `undefined` until first written, `at` all on. */
			switches: keyed(Switches),
			/**
			 * Sets the switches given of thing `thing`; the others stay. A write still under way when the thing is deleted
			 * can land after `clear` and leave its value behind; nothing reads it then.
			 */
			set: method(obj({ thing: ThingId, switches: SomeSwitches })),
			/** Removes thing `thing`'s switches. Safe to repeat. */
			clear: method(obj({ thing: ThingId })),
		},
	});
	const serve = (host: FacetHost<P4Principal>): void => {
		host.serve(Store, (_params, self) => {
			const switches = self.document(documents);
			return {
				switches,
				set: async ({ thing, switches: given }, ctx) => {
					await switches.change(
						thing,
						(draft) => {
							if (given.user !== undefined) draft.user = given.user;
							if (given.project !== undefined) draft.project = given.project;
						},
						ctx,
					);
					return null;
				},
				clear: async ({ thing }, ctx) => {
					await switches.retire(thing, ctx);
					return null;
				},
			};
		});
	};
	return { Store, serve };
}

/** A store of switches (see the file's head). */
type SwitchesStore = ReturnType<typeof switchesStore>;

const skills = switchesStore("skills");
const templates = switchesStore("templates");

/** The skills things' switches and their writes. */
export const SkillsStore = skills.Store;

/** The prompt templates things' switches and their writes. */
export const TemplatesStore = templates.Store;

/** Serves the skills kind and the prompt templates kind, each over its store, and the stores. */
export function serveSwitchesKinds(host: FacetHost<P4Principal>): void {
	skills.serve(host);
	thingServer(host, SkillsKind, switchesKind(skills.Store));
	templates.serve(host);
	thingServer(host, TemplatesKind, switchesKind(templates.Store));
}

/**
 * A kind whose state is the two switches, served over `Store`: a caller's object pins its thing's switches and reads
 * them live, `set` writes those given, a make's input the first ones, gone with the thing.
 */
function switchesKind(Store: SwitchesStore["Store"]) {
	return {
		implement: ({ thing, self }: { readonly thing: ThingId; readonly self: Self<P4Principal> }) => {
			const store = self.get(Store, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			return {
				user: () => self.derive([value], ([switches]) => switches.user),
				project: () => self.derive([value], ([switches]) => switches.project),
				set: (switches: Static<typeof SomeSwitches>, ctx: Ctx<P4Principal>) => store.set({ thing, switches }, ctx),
			};
		},
		making: async (
			{ thing, input }: { readonly thing: ThingId; readonly input: Static<typeof SomeSwitches> },
			ctx: Ctx<P4Principal>,
		) => {
			if (input.user === undefined && input.project === undefined) return;
			await (await ctx.get(Store, {})).set({ thing, switches: input }, ctx);
		},
		deleted: async (thing: ThingId, ctx: Ctx<P4Principal>) => {
			await (await ctx.get(Store, {})).clear({ thing }, ctx);
		},
	};
}
