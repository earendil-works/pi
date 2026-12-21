// Public registry. A plugin can share the very same declarations between its kind and expose().
import {
	type AnyKind,
	agentTool,
	type Contract,
	Followed,
	type Method,
	memberNames,
	obj,
	type Schema,
	type ThingId,
	ticksOf,
} from "@earendil-works/pi-roam/v1";
import { roamMcpPlugin } from "./plugin.ts";
import { embedded, makeSchema, methodInput, Target } from "./schemas.ts";

type Current<C extends Contract> = NonNullable<C["~shape"]>["history"] extends readonly [
	...unknown[],
	infer Last extends { members: { state: Record<string, Schema | Followed>; methods: Record<string, Method> } },
]
	? Last["members"]
	: never;

/** Opt in to each workspace action separately. A make exposes the whole input, including any hooks it triggers. */
export type WorkspaceExposure = {
	make?: boolean;
	rename?: boolean;
};

/** Opt in only members safe to call on this one thing with the authority of the person. Events aren't snapshots. */
export type Exposure<K extends AnyKind> = WorkspaceExposure & {
	remove?: boolean;
	state?: Partial<Current<K["contract"]>["state"]>;
	methods?: Partial<Current<K["contract"]>["methods"]>;
	/** These methods must have no side effects: read-only apps can call them. Name them before verb aliases. */
	readOnlyMethods?: readonly (keyof Current<K["contract"]>["methods"] & string)[];
	verbs?: Partial<Record<keyof Current<K["contract"]>["state"] | keyof Current<K["contract"]>["methods"], string>>;
};

/** The selected contract member and the ticks giving it. */
export type Member = {
	name: string;
	tool: string;
	input: Schema<{ thing: ThingId; args?: unknown }>;
	output: Schema<{ value: unknown }>;
	// A plain member has no giving ticks. Others require at least one of these ticks.
	givenBy: readonly string[];
} & ({ kind: "state"; access: "read" } | { kind: "method"; noArgs: boolean; access: "read" | "write" });

/** The opt-ins for one thing kind or workspace kind. All actions are off unless selected. */
export type Registration =
	| {
			target: "thing";
			kind: AnyKind;
			members: readonly Member[];
			make?: ReturnType<typeof makeSchema>;
			rename?: boolean;
			remove?: boolean;
	  }
	| ({ target: "workspace"; kind: { name: string } } & WorkspaceExposure);

/** One contribution per server plugin, containing all the kinds it wants to publish. */
export const McpThings = roamMcpPlugin.registry<readonly Registration[], ReadonlyMap<string, Registration>>("things", {
	version: 1,
});

/** Allow a workspace kind's creation and/or rename. No cascading deletes, archive operations or sharing changes. */
export function exposeWorkspace(name: string, { make, rename }: WorkspaceExposure): Registration {
	return { target: "workspace", kind: { name }, make, rename };
}

/** Turn the selected members of a thing contract into descriptions, never server-privileged handlers. */
export function expose<K extends AnyKind>(kind: K, selected: Exposure<NoInfer<K>>): Registration {
	const names = memberNames(kind.contract);
	const ticks = ticksOf(kind.contract);
	const verbs: Readonly<Record<string, string | undefined>> = selected.verbs ?? {};
	const used = new Set(["make"]);
	function member(name: string, section: "methods" | "state", result: Schema) {
		if (!names[section].includes(name)) throw new Error(`roam-mcp: unknown ${section} member ${kind.name}.${name}`);
		const verb = verbs[name] ?? name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replaceAll("_", "-");
		const tool = agentTool(kind.name, verb);
		if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(verb) || used.has(verb) || tool.length > 128)
			throw new Error(`roam-mcp: invalid or duplicate verb ${verb} on ${kind.name}`);
		used.add(verb);
		const givenBy = ticks.filter((t) => t.gives.includes(name)).map((t) => t.name);
		return { name, tool, output: obj({ value: embedded(result) }), givenBy };
	}
	const members: Member[] = [];
	const states: Partial<Record<string, Schema | Followed>> = selected.state ?? {};
	for (const [name, state] of Object.entries(states)) {
		if (!state) continue;
		members.push({
			...member(name, "state", state instanceof Followed ? state.schema : state),
			kind: "state",
			input: Target,
			access: "read",
		});
	}
	const methods: Partial<Record<string, Method>> = selected.methods ?? {};
	const readOnly = new Set<string>(selected.readOnlyMethods);
	for (const [name, method] of Object.entries(methods)) {
		if (!method) continue;
		members.push({
			...member(name, "methods", method.result),
			kind: "method",
			...methodInput(method.args, readOnly.has(name)),
			access: readOnly.has(name) ? "read" : "write",
		});
	}
	const { make, rename, remove } = selected;
	return { target: "thing", kind, members, make: make ? makeSchema(kind.info.input) : undefined, rename, remove };
}
