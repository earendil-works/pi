// Tool switches on a session's worker (`toolSwitches`, target §6, §8): a plugin's tools given through the nearest
// thing of its tool switches kind held with Use, each only while its switch is on, and the kind's own tools for the
// agents (`make`, `config`, `switch`) while its `manage` is on (a call checks again; with nothing held they are gone
// too: `managed-tools.ts`). The tools are named under the kind (`pi__docs__tools__list`), beside its own; tools
// named otherwise (another kind's, `pi__markdown_documents__document__read`, or names kept from before a kind gave
// them, `pi__things__workspace__things`) keep their namespace, which the part declares as its own (`ownNamespace`). The
// kind's own tools may be listed in that namespace too (`switchesTools`' `namespace`), so the kind adds no line of its
// own to every request. A switch is followed, not only the grant: the part is given again when the switched-off set changes,
// so the next request lacks a tool switched off; a call is checked again (its thing still the nearest given, its
// reference live with Use, its switch on now), so a call the model emitted before the harness dropped a tool is
// refused; a call already running finishes. No thing held (a quiet place, or Pi's hidden): none of the tools.

import {
	type AnyKind,
	agentKind,
	agentTool,
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Ctx,
	type FacetSelf,
	forbidden,
	type IdOf,
	invalid,
	Locate,
	type NativeWatchable,
	NOT_ASKED,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	reportError,
	type Static,
	str,
	type ThingId,
	until,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { againWhen } from "./again-when.ts";
import { inEffectAt, makeAsAgents, noPlace, WORKSPACE_FROM } from "./agent-make.ts";
import { getThing } from "./get-thing.ts";
import {
	answered,
	type CodeModeTool,
	defineTool,
	type GivenAnswer,
	type HarnessTool,
	type HeldThing,
	type SessionObjects,
} from "./harness-part.ts";
import { managedPart, managedTools } from "./managed-tools.ts";
import { ROLE_FIX } from "./role-fix.ts";
import { thingHarness } from "./thing-harness.ts";
import { thingTools } from "./thing-tools.ts";
import { takenSwitch } from "./tool-names.ts";
import { MANAGE, switchOf } from "./tool-switches.ts";

/** The namespace switched tools named otherwise than under their switches' kind are in: its line and instructions. */
export type SwitchedNamespace = NonNullable<CodeModeTool["namespace"]>;

/**
 * A tool switches thing as its reference gives it with a tick: `toolSwitches` declared these members, which TypeScript
 * can't follow through a kind generic over its switches.
 */
type Switches = {
	readonly granted: ReadonlySet<string>;
	readonly disabled: NativeWatchable<readonly string[]>;
	switchTool(args: { readonly tool: string; readonly on: boolean }, ctx: Ctx<PiRoamPrincipal>): Promise<string[]>;
};

/** `ref` with tick `tick` granted, as a tool switches thing's members (see `Switches`); else `undefined`. */
function withTick(ref: object | undefined, tick: "read" | "use" | "edit"): Switches | undefined {
	// Every reference has `granted`; a kind `toolSwitches` declared gives these members with Read (Use and Edit give it).
	const switches = ref as Switches | undefined;
	return switches?.granted.has(tick) === true ? switches : undefined;
}

/**
 * Gives the session's agents `tools` through tool switches kind `Kind`: the nearest held with Use decides, each tool
 * only while its switch (`switchOf`) is on, and the kind's own tools (`switchesTools`) only while `manage` is (see the
 * file's head). `tools` are the tools, or a function making them of the session's objects (as `thingTools`' `tools`).
 * Named under the kind, or in `namespace`, the part's own, for tools named otherwise.
 */
export function switchedTools(
	self: FacetSelf,
	Kind: AnyKind,
	tools: readonly CodeModeTool[] | ((objects: SessionObjects) => readonly CodeModeTool[]),
	namespace?: SwitchedNamespace,
): void {
	// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the part
	// again, and a tool built from the one before refuses its call from then on.
	let nearestNow: ThingId | undefined;
	const inEffect = (thing: ThingId) => thing === nearestNow;
	/** The tools left out for their switch's name, each told once. */
	const told = new Set<string>();
	thingHarness(self, Kind, (things, objects) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTick(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return managedPart(undefined);
		const off = use.disabled.value;
		const all = (typeof tools === "function" ? tools(objects) : tools).filter(({ name }) => {
			if (switchOf(name) !== MANAGE) return true;
			// A plugin in JavaScript, or one built before the types refused it.
			if (!told.has(name))
				reportError(`pi-roam harness: ${Kind.name}`, new Error(takenSwitch(name)), BACKGROUND_CONTEXT);
			told.add(name);
			return false;
		});
		const on = all.filter((tool) => !off.includes(switchOf(tool.name)));
		return {
			tools: on.map((tool) => guarded(tool, namespace, nearest, inEffect)),
			...(on.length === 0 ? { description: settingsOnly(Kind) } : {}),
			...(namespace === undefined ? {} : { ownNamespace: namespace.name }),
			...managedPart(off),
			// The switches off as one string in the kind's order, compared with `===`: an exception to the repo's
			// no-serialized-compare rule (a rare flip; simple), as the coding tools' part does.
			again: againWhen([use.disabled], (now) =>
				[...all.map((tool) => switchOf(tool.name)), MANAGE].filter((name) => now.includes(name)).join(","),
			),
		};
	});
}

/**
 * The namespace's line while none of set `Kind`'s tools is on: only its own are listed, so it promises nothing of the
 * others.
 */
function settingsOnly(Kind: AnyKind): string {
	return `${Kind.info.seed?.name ?? agentKind(Kind.name)}: settings only.`;
}

/**
 * `tool` (in `namespace` when given), refusing a call once `held` is no longer the thing in effect (`inEffect`), its reference no
 * longer gives the agents Use, or its switch is off.
 */
function guarded(
	tool: CodeModeTool,
	namespace: SwitchedNamespace | undefined,
	held: HeldThing,
	inEffect: (thing: ThingId) => boolean,
): HarnessTool {
	const name = switchOf(tool.name);
	return {
		...tool,
		...(namespace === undefined ? {} : { namespace }),
		execute: async (args, api, context) => {
			// Loading (a link down a moment, a reload) says nothing about access: the call waits until it settles. In every
			// other state but live the grant and the switches are only their last values: refused, on purpose.
			if (held.ref.state.value.kind === "loading") await settled(held, context);
			if (!inEffect(held.thing)) throw forbidden(`${tool.name} comes from tool switches no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTick(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`${tool.name} is no longer given here`);
			if (use.disabled.value.includes(name)) throw forbidden(`${tool.name} is switched off here`);
			return tool.execute(args, api, context);
		},
	};
}

/**
 * Waits until `held`'s reference leaves `loading` (its reference ending ends the wait too); rejects only with
 * `context`'s abort reason.
 */
async function settled(held: HeldThing, context: Context): Promise<void> {
	try {
		await until(held.ref.state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}

/** Where a tool switches make applies for the agent that made it. */
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");

/** What the harness's give of a made thing says of it. */
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

/**
 * Where a tool switches kind's own tools are listed: in the kind's namespace, its line and instructions given here, or
 * in `namespace`, the switched tools' (`switchedTools`' own): no line more in every request. `makes` is what the
 * switched tools make ("a document"), which the kind's own `make` says it doesn't: in one namespace two tools named
 * `make` can stand, and a search for "make a port forward" finds the kind's own beside `open`.
 */
type Listed =
	| {
			readonly description: string;
			readonly instructions?: string;
			readonly namespace?: undefined;
			readonly makes?: string;
	  }
	| {
			readonly namespace: SwitchedNamespace;
			readonly makes: string;
			readonly description?: undefined;
			readonly instructions?: undefined;
	  };

/**
 * Gives the session's agents tool switches kind `Kind`'s own tools (`make`, `config`, `switch`, and `own`'s, built per
 * session's objects; with `scope`, the main conversation's only), over its tools' switches `names` and `manage`, made
 * things named `seed`. They are named under the kind and listed in its namespace, whose `description` and
 * `instructions` (`api()`'s) are the kind's line, for the switched tools named under the kind too; or, with
 * `namespace`, listed there (`Listed`).
 */
export function switchesTools(
	self: FacetSelf,
	Kind: AnyKind,
	{
		description,
		instructions,
		namespace,
		makes,
		names,
		seed,
		own,
		scope,
	}: Listed & {
		readonly names: readonly string[];
		readonly seed: string;
		/** More of the kind's own tools (a setting of a session's the kind keeps), under `manage` as the others. */
		readonly own?: (objects: SessionObjects) => readonly CodeModeTool[];
		/** `"main"`: every one of the kind's own tools the main conversation's only, as its switched tools are. */
		readonly scope?: "main";
	},
): void {
	const switches: readonly string[] = [...names, MANAGE];
	/** `name`, once it is a switch the kind knows; else refused, naming those. */
	const known = (name: string): string => {
		if (!switches.includes(name)) throw invalid("args", `${name} is no switch here: ${switches.join(", ")}`);
		return name;
	};
	const Id = str<IdOf<typeof Kind>>();
	// Switches by their names in a text, checked at the call: these tools are read with the switched ones each time a
	// script looks those up, so their types stay short.
	const Off = arr(str());
	const from = `\`thing\` from ${agentTool(Workspace.name, "things")}`;
	const other = makes === undefined ? "" : `, not ${makes}`;
	thingTools(self, Kind, {
		description: description ?? namespace.description,
		...(instructions === undefined ? {} : { instructions }),
		tools: (objects: SessionObjects) => {
			const { here, given } = objects;
			return managedTools(here, Kind, [
				defineTool({
					name: "make",
					description:
						`Makes a set of ${seed} for a place${other}: its agents' tools, as in effect there, ` +
						`\`disabled\` off (names' last parts; ${WORKSPACE_FROM}, else your session; needs Admin, one a place).`,
					parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Off) }),
					structuredOutputSchema: obj({ thing: Id, applies: Applies }),
					execute: async ({ workspace, disabled }, _api, context) => {
						const off = disabled?.map(known);
						// Read before the write, so nothing fails after it: the destination, what is in effect there, the path.
						const made = await chord(async (ctx) => {
							const nearest = withTick(await inEffectAt(here, workspace, Kind, ctx), "read");
							const session = here.info.value.workspace;
							const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
							if (located.value.kind !== "ready") throw noPlace(session);
							const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
							// The kind's input, `{ disabled }`, which TypeScript can't follow through a generic kind.
							const input = { disabled: off ?? [...(nearest?.disabled.value ?? [])] } as never;
							return { thing: await makeAsAgents(here, workspace, Kind, { name: seed, input }, ctx), onPath };
						}, context);
						const applies = made.onPath ? APPLIES[await given(Kind, made.thing, context)] : "elsewhere";
						return answered({ thing: made.thing, applies });
					},
				}),
				defineTool({
					name: "config",
					description: `Reads what a set has off (${from}).`,
					parameters: obj({ thing: Id }),
					structuredOutputSchema: obj({ disabled: Off }),
					replay: "safe",
					execute: async ({ thing }, _api, context) =>
						answered({
							disabled: await chord(
								async (ctx) => [...(await opened(Kind, thing, "read", ctx)).disabled.value],
								context,
							),
						}),
				}),
				defineTool({
					name: "switch",
					description:
						`Switches one of a set's tools (${from}; needs Admin): \`tool\` is its name's last part, or ` +
						"`manage`: these.",
					parameters: obj({ thing: Id, tool: str(), on: bool() }),
					structuredOutputSchema: obj({ disabled: Off }),
					execute: async ({ thing, tool, on }, _api, context) =>
						answered({
							disabled: await chord(
								async (ctx) =>
									(await opened(Kind, thing, "edit", ctx)).switchTool({ tool: known(tool), on }, ctx),
								context,
							),
						}),
				}),
				...(own?.(objects) ?? []),
			]).map((tool) => ({
				...tool,
				// Listed there after the switched tools, whose line comes first: this one is read once none of them is on.
				...(namespace === undefined
					? {}
					: { namespace: { name: namespace.name, description: settingsOnly(Kind) } }),
				...(scope === undefined ? {} : { scope }),
			}));
		},
	});
}

/** Thing `thing` of `Kind` for this call with tick `tick` (`getThing`); else refused, naming what the agents may do. */
async function opened(
	Kind: AnyKind,
	thing: ThingId,
	tick: "read" | "edit",
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Switches> {
	const ref = await getThing(Kind, thing as IdOf<typeof Kind>, ctx);
	const granted = withTick(ref, tick);
	if (granted !== undefined) return granted;
	const may =
		withTick(ref, "read") !== undefined ? `you may read ${thing} but not ${tick} it` : `you may not ${tick} ${thing}`;
	throw forbidden(`${may} (${ROLE_FIX})`);
}
