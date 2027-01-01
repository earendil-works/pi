// The stores of the prompt plugin's kinds with a user and a project switch (skills, templates), and both kinds served.
// Each thing's switches are one document keyed by the thing's id, all on until first written. Never listed, sorted or
// searched, so a document, not a table. A store checks no caller (the things layer admits); each write passes the
// lock check in its commit (the files may lock Pi's switches, `switches-policy.ts`). Server only.

import {
	type Ctx,
	type FacetHost,
	type IdOf,
	type Implementation,
	keyed,
	method,
	obj,
	type PiRoamPrincipal,
	type Static,
	type StringSchema,
	type ThingKind,
	type ThingValue,
} from "@earendil-works/pi-roam/v1";
import { type ManageOff, manageValue } from "@earendil-works/pi-roam/v1/harness";
import { checkLocks, policySnapshot, type ThingAccepts, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveManage } from "@earendil-works/pi-roam/v1/server/harness";
import {
	SKILLS_SWITCHES,
	SkillsId,
	SkillsKind,
	SkillsSwitches,
	SomeSkillsSwitches,
	SomeTemplatesSwitches,
	TEMPLATES_SWITCHES,
	TemplatesId,
	TemplatesKind,
	TemplatesSwitches,
} from "./contract.ts";
import { promptPlugin } from "./plugin.ts";
import { setSwitches, switchesPolicy } from "./switches-policy.ts";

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
		initial: () => ALL_ON,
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

/** Whether agents in a skills thing's place can change it, a value per thing. */
const SkillsManage = promptPlugin.thingValue(SkillsKind, "skills-manage", manageValue);

/** Whether agents in a prompt templates thing's place can change it, a value per thing. */
const TemplatesManage = promptPlugin.thingValue(TemplatesKind, "templates-manage", manageValue);

/** The switches of a thing never written: all on. */
const ALL_ON = { user: true, project: true };

/** A store of switches (see the file's head), its things' ids `Id`. */
type SwitchesStore<Id extends string> = ReturnType<typeof switchesStore<Id>>;

const skills = switchesStore("skills", SkillsId, SkillsSwitches, SomeSkillsSwitches);
const templates = switchesStore("templates", TemplatesId, TemplatesSwitches, SomeTemplatesSwitches);

/** The skills things' switches and their writes. */
export const SkillsStore = skills.Store;

/** The prompt templates things' switches and their writes. */
export const TemplatesStore = templates.Store;

/** Serves the skills kind and the prompt templates kind, each over its store, and the stores. */
export function serveSwitchesKinds(host: FacetHost<PiRoamPrincipal>): void {
	serveSwitchesKind(host, SkillsKind, skills, SkillsManage, SKILLS_SWITCHES);
	serveSwitchesKind(host, TemplatesKind, templates, TemplatesManage, TEMPLATES_SWITCHES);
}

/** What a make of either kind hands over: some of its switches, and `disabled` (`MANAGED`). */
type SwitchesInput = Static<typeof SomeSkillsSwitches> & { readonly disabled?: ManageOff | undefined };

/**
 * Serves `store` and `Kind`, whose state is the two switches, over it: a caller's object pins its thing's switches and
 * reads them live, `set` writes those given, a make's input the first ones, gone with the thing.
 */
function serveSwitchesKind<C extends (typeof SkillsKind | typeof TemplatesKind)["contract"]>(
	host: FacetHost<PiRoamPrincipal>,
	Kind: ThingKind<C, SwitchesInput, undefined>,
	{ documents, Store }: SwitchesStore<IdOf<typeof Kind>>,
	Manage: ThingValue<ThingKind<C, SwitchesInput, undefined>, ManageOff>,
	fields: typeof SKILLS_SWITCHES | typeof TEMPLATES_SWITCHES,
): void {
	host.serve(Store, (_params, self) => {
		const switches = self.document(documents);
		const policy = policySnapshot(self);
		return {
			switches,
			set: ({ thing, switches: given }, ctx) =>
				self.tx(async (tx) => {
					const changes = setSwitches(await tx.draft(switches, thing), given);
					tx.check(() => checkLocks(policy, Kind.name, thing, changes, ctx));
					return null;
				}, ctx),
			clear: async ({ thing }, ctx) => {
				await switches.retire(thing, ctx);
				return null;
			},
		};
	});
	thingServer(host, Kind, {
		values: [Manage],
		// Version 2 of both only added the switch whether agents here can change it: nothing to map. What `accepts` takes is
		// worked out from the contract, which TypeScript knows only as a type parameter here.
		accepts: { 1: {} } as ThingAccepts<C, undefined>,
		implement: ({ thing, self }) => {
			const store = self.get(Store, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			// `C` is the skills' or the templates' contract, both with these members: TypeScript can't check members
			// against a contract it knows only as a type parameter.
			return {
				user: () => self.derive([value], ([switches]) => switches.user),
				project: () => self.derive([value], ([switches]) => switches.project),
				set: (switches: Static<typeof SomeSkillsSwitches>, ctx: Ctx<PiRoamPrincipal>) =>
					store.set({ thing, switches }, ctx),
				...serveManage(Manage.at(self, thing)),
			} as Omit<Implementation<C, Ctx<PiRoamPrincipal>>, "name">;
		},
		making: async ({ thing, input }, ctx) => {
			const { disabled, ...switches } = input;
			if (disabled !== undefined) await Manage.start(thing, disabled, ctx);
			if (switches.user === undefined && switches.project === undefined) return;
			await (await ctx.get(Store, {})).set({ thing, switches }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Store, {})).clear({ thing }, ctx);
		},
		policy: switchesPolicy(
			fields,
			async (thing, ctx) => (await (await ctx.get(Store, {})).switches.get(thing, ctx)) ?? ALL_ON,
			async (thing, switches, ctx) => (await ctx.get(Store, {})).set({ thing, switches }, ctx),
		),
	});
}
