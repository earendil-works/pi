// A settings kind's own tools (`make`, `config`, `switch`, `configure`) where its thing is in effect (target §6): every
// kind that gives agents such tools keeps a switch `manage` in its `disabled` (the switches off), "Agents in here can
// change this". The nearest thing held decides: with `manage` on, its part gives the kind's own tools (`managedPart`,
// `managedHeld`); with it off, or with none held (a closed place, the kind disabled there), it withholds them, and a
// call of one the model emitted before is refused (`managedTools`). So agents in a place never make its first one: a
// person does, or an agent sitting elsewhere that is Admin there, whose own place decides what it has.

import {
	type AnyKind,
	agentKind,
	type Ctx,
	forbidden,
	type NativeWatchable,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { againWhen } from "./again-when.ts";
import { inEffectAt } from "./agent-make.ts";
import type { CodeModeTool, HarnessPart, SessionObjects } from "./harness-part.ts";
import { MANAGE } from "./tool-switches.ts";

/**
 * What a part of a settings kind answers beside its tools for its switches off `off` (`undefined`: none in effect): the
 * kind's own tools withheld while `manage` is off, and while none is in effect.
 */
export function managedPart(off: readonly string[] | undefined): Pick<HarnessPart, "kindTools"> {
	return off === undefined || off.includes(MANAGE) ? { kindTools: "withheld" } : {};
}

/**
 * What a settings kind's part answers over the things held `things` (nearest last) when it follows nothing else:
 * `managedPart` of the nearest with Read, and again when its `manage` flips.
 */
export function managedHeld(things: readonly { readonly ref: object }[]): Pick<HarnessPart, "kindTools" | "again"> {
	const off = offOf(things.at(-1)?.ref);
	if (off === undefined) return managedPart(undefined);
	return { ...managedPart(off.value), again: againWhen([off], (now) => now.includes(MANAGE)) };
}

/**
 * Settings kind `Kind`'s own tools (its `thingTools`), each refusing a call while none of the kind is in effect for the
 * session (the nearest with Read), or the one that is has `manage` off.
 */
export function managedTools(
	here: SessionObjects["here"],
	Kind: AnyKind,
	tools: readonly CodeModeTool[],
): CodeModeTool[] {
	return tools.map((tool) => ({
		...tool,
		execute: async (args, api, context) => {
			await chord((ctx) => mayManage(here, Kind, ctx), context);
			return tool.execute(args, api, context);
		},
	}));
}

/** Refuses the agents of `here` while the thing of `Kind` in effect there doesn't let them change it (`managedTools`). */
async function mayManage(here: SessionObjects["here"], Kind: AnyKind, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const off = offOf(await inEffectAt(here, undefined, Kind, ctx))?.value;
	if (off === undefined) throw forbidden(`there is no ${agentKind(Kind.name)} here for you to change: ask a person`);
	if (off.includes(MANAGE))
		throw forbidden(`agents here can't change ${agentKind(Kind.name)} ("manage" is off: ask a person)`);
}

/** The switches off of `ref`, a settings kind's thing, with Read; `undefined` without it (or no thing). */
function offOf(ref: object | undefined): NativeWatchable<readonly string[]> | undefined {
	// Every reference has `granted`; every kind with a `manage` switch gives `disabled` with Read, which TypeScript can't
	// follow through a generic kind.
	const switches = ref as
		| { readonly granted: ReadonlySet<string>; readonly disabled: NativeWatchable<readonly string[]> }
		| undefined;
	return switches?.granted.has("read") === true ? switches.disabled : undefined;
}
