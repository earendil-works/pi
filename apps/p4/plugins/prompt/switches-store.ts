// The stores of the prompt plugin's kinds with a user and a project switch (`SkillsStore`, `pi.prompt.skills-store`;
// `TemplatesStore`, `pi.prompt.templates-store`), and both kinds served over them (`serveSwitchesKinds`, each kind by
// the one `serveSwitchesKind`): each thing's switches, one keyed document per thing (the key is the thing's id), all
// on until first written. Never listed, sorted or searched, so a document, not a table: read by key, loaded while held,
// a write one stored change. A store checks no caller (the things layer admits). Server only.

import {
	type Ctx,
	type FacetHost,
	type IdOf,
	type Implementation,
	keyed,
	method,
	obj,
	type P4Principal,
	type Static,
	type StringSchema,
	type ThingKind,
} from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import {
	SkillsId,
	SkillsKind,
	SkillsSwitches,
	SomeSkillsSwitches,
	SomeTemplatesSwitches,
	TemplatesId,
	TemplatesKind,
	TemplatesSwitches,
} from "./contract.ts";
import { promptPlugin } from "./plugin.ts";

/**
 * The store of the switches of one kind's things (`Id`: its things' ids), by the kind's short name (the document's;
 * with `-store`, the store's) and its switches' schemas.
 */
function switchesStore<Id extends string>(
	short: string,
	Id: StringSchema<Id>,
	Switches: typeof SkillsSwitches | typeof TemplatesSwitches,
	SomeSwitches: typeof SomeSkillsSwitches | typeof SomeTemplatesSwitches,
) {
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
			set: method(obj({ thing: Id, switches: SomeSwitches })),
			/** Removes thing `thing`'s switches. Safe to repeat. */
			clear: method(obj({ thing: Id })),
		},
	});
	return { documents, Store };
}

/** A store of switches (see the file's head), its things' ids `Id`. */
type SwitchesStore<Id extends string> = ReturnType<typeof switchesStore<Id>>;

const skills = switchesStore("skills", SkillsId, SkillsSwitches, SomeSkillsSwitches);
const templates = switchesStore("templates", TemplatesId, TemplatesSwitches, SomeTemplatesSwitches);

/** The skills things' switches and their writes. */
export const SkillsStore = skills.Store;

/** The prompt templates things' switches and their writes. */
export const TemplatesStore = templates.Store;

/** Serves the skills kind and the prompt templates kind, each over its store, and the stores. */
export function serveSwitchesKinds(host: FacetHost<P4Principal>): void {
	serveSwitchesKind(host, SkillsKind, skills);
	serveSwitchesKind(host, TemplatesKind, templates);
}

/**
 * Serves `store` and `Kind`, whose state is the two switches, over it: a caller's object pins its thing's switches and
 * reads them live, `set` writes those given, a make's input the first ones, gone with the thing.
 */
function serveSwitchesKind<C extends (typeof SkillsKind | typeof TemplatesKind)["contract"]>(
	host: FacetHost<P4Principal>,
	Kind: ThingKind<C, Static<typeof SomeSkillsSwitches>, undefined>,
	{ documents, Store }: SwitchesStore<IdOf<typeof Kind>>,
): void {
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
	thingServer(host, Kind, {
		implement: ({ thing, self }) => {
			const store = self.get(Store, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			// `C` is the skills' or the templates' contract, both with these members: TypeScript can't check members
			// against a contract it knows only as a type parameter.
			return {
				user: () => self.derive([value], ([switches]) => switches.user),
				project: () => self.derive([value], ([switches]) => switches.project),
				set: (switches: Static<typeof SomeSkillsSwitches>, ctx: Ctx<P4Principal>) =>
					store.set({ thing, switches }, ctx),
			} as Omit<Implementation<C, Ctx<P4Principal>>, "name">;
		},
		making: async ({ thing, input }, ctx) => {
			if (input.user === undefined && input.project === undefined) return;
			await (await ctx.get(Store, {})).set({ thing, switches: input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Store, {})).clear({ thing }, ctx);
		},
	});
}
