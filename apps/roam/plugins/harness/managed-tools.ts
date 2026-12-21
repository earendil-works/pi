// An agent tools kind's own tools under its `manage` switch (target §6): every agent tools kind keeps `manage` in its
// `disabled` (the switches off). Off where the kind's thing is in effect, its part withholds the kind's own tools
// (`managedPart`) and a call of one the model emitted before is refused (`managedTools`): the nearest held with Read
// decides; with none held they are given, so an agent may make the first.

import { type AnyKind, agentKind, forbidden, type NativeWatchable } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { inEffectAt } from "./agent-make.ts";
import type { CodeModeTool, HarnessPart, SessionObjects } from "./harness-part.ts";
import { MANAGE } from "./tool-switches.ts";

/** What a part of an agent tools kind answers beside its tools for its switches off `off`: the kind's own tools withheld while `manage` is. */
export function managedPart(off: readonly string[]): Pick<HarnessPart, "kindTools"> {
	return off.includes(MANAGE) ? { kindTools: "withheld" } : {};
}

/**
 * Agent tools kind `Kind`'s own tools (its `thingTools`), each refusing a call while the kind's thing in effect for the
 * session (the nearest held with Read) has `manage` off.
 */
export function managedTools(
	here: SessionObjects["here"],
	Kind: AnyKind,
	tools: readonly CodeModeTool[],
): CodeModeTool[] {
	return tools.map((tool) => ({
		...tool,
		execute: async (args, api, context) => {
			const off = await chord(async (ctx) => disabledOf(await inEffectAt(here, undefined, Kind, ctx)), context);
			if (off.includes(MANAGE))
				throw forbidden(
					`managing ${agentKind(Kind.name)} is switched off here ("manage" is off: a person switches it on)`,
				);
			return tool.execute(args, api, context);
		},
	}));
}

/** The switches off of `ref` read with Read: none without Read (or no thing). */
function disabledOf(ref: object | undefined): readonly string[] {
	// Every reference has `granted`; every agent tools kind gives `disabled` with Read, which TypeScript can't follow
	// through a generic kind.
	const switches = ref as
		| { readonly granted: ReadonlySet<string>; readonly disabled: NativeWatchable<readonly string[]> }
		| undefined;
	return switches?.granted.has("read") === true ? switches.disabled.value : [];
}
