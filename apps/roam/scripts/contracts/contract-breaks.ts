// What this checkout's contracts break for plugins built against a release's (`contractBreaks`): a released version
// changed in place, one nobody serves any more, a registry's entries or a component's props that no longer fit. Each
// with the key an exception to it is listed under (`test/released-contracts.test.ts`) and what its author does instead.

import type { ObjectContract, PluginContracts } from "./contracts-now.ts";
import { type Side, shapeBreaks, type Typed } from "./shape-breaks.ts";
import type { Shape } from "./type-shapes.ts";

/** One break: its key, the contracts it reaches plugins through, and what to do. */
export type ContractBreak = { readonly key: string; readonly through: readonly string[]; readonly instead: string };

/** What its author does about each kind of break. */
const INSTEAD: Readonly<Record<"inPlace" | "unserved" | "gone" | "entry" | "props", string>> = {
	inPlace:
		"put the released version back as it was and make the change its next one: `evolve(V1, (e) => e.…)`, its server naming the old one in `accepts` (`accepts: { 1: {} }` also where a member was only added)",
	unserved:
		"name the version in `accepts` where its server serves it (`host.serve`, `thingServer`), with what changed",
	gone: "keep it exported and served beside what replaces it",
	entry: "keep the old shape beside the new one (an optional member more breaks nobody), or declare the registry with its next `version` and map the old one both ways in its `host.serve`, `accepts: { 1: { contribution, value } }`",
	props: "keep the old props working and make a new one optional: a component has no versions",
};

/** See the file's head; each break once, whatever it reaches plugins through. */
export function contractBreaks(released: PluginContracts, now: PluginContracts): readonly ContractBreak[] {
	const found = new Map<string, { readonly through: string[]; readonly instead: string }>();
	const add = (key: string, through: string, instead: string) => {
		const known = found.get(key);
		if (known === undefined) found.set(key, { through: [through], instead });
		else if (!known.through.includes(through)) known.through.push(through);
	};
	for (const [name, was] of Object.entries(released.contracts)) {
		const is = now.contracts[name];
		if (is === undefined || is.kind !== was.kind) {
			add(`${name}: gone`, was.at, INSTEAD.gone);
			continue;
		}
		const shapes = (side: Side, before: Shape, after: Shape, instead: string) => {
			const typed = (shape: Shape, { types }: PluginContracts): Typed => ({ shape, types });
			for (const text of shapeBreaks(typed(before, released), typed(after, now), side, name))
				add(`${text} (a plugin ${side} it)`, `${name}, ${is.at}`, instead);
		};
		if (was.kind === "object" && is.kind === "object")
			for (const { key, instead } of versionBreaks(name, was, is)) add(key, is.at, instead);
		if (was.kind === "registry" && is.kind === "registry") {
			if (was.version === is.version) {
				shapes("gives", was.entry, is.entry, INSTEAD.entry);
				shapes("gets", was.value, is.value, INSTEAD.entry);
			}
			for (const version of [...was.accepts, was.version])
				if (version !== is.version && !is.accepts.includes(version))
					add(`${name} v${version}: no longer served`, is.at, INSTEAD.entry);
		}
		if (was.kind === "component" && is.kind === "component") {
			shapes("gives", was.props, is.props, INSTEAD.props);
			shapes("gets", was.props, is.props, INSTEAD.props);
		}
	}
	return [...found].map(([key, rest]) => ({ key, ...rest }));
}

/** The released versions of object contract `name` that changed in place, or that are served no more. */
function versionBreaks(
	name: string,
	was: ObjectContract,
	is: ObjectContract,
): readonly { readonly key: string; readonly instead: string }[] {
	// One nothing in Pi Roam serves (an interface: kinds do) has every version it declared.
	const versions = was.served.length > 0 ? was.served : Object.keys(was.versions).map(Number);
	return versions.flatMap((version) => {
		const now = is.versions[version];
		if (now !== undefined && now !== was.versions[version])
			return [{ key: `${name} v${version}: changed in place`, instead: INSTEAD.inPlace }];
		const there = was.served.length > 0 ? is.served.includes(version) : now !== undefined;
		return there ? [] : [{ key: `${name} v${version}: no longer served`, instead: INSTEAD.unserved }];
	});
}
