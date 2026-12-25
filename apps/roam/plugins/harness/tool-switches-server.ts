// Tool switches on the server (`toolSwitches`, target §4): a tool switches kind's things' switches, a value per thing
// of the kind's own plugin (`switchesValue`): written by the kind's `making` from its input, flipped one switch at a
// time in the value's transaction (two flips at once both hold), and retired with its thing by the base.
// `serveToolSwitches` registers a plugin's kind over it; `serveManage` gives a kind of its own `MANAGED`'s members.

import type {
	Contract,
	Ctx,
	FacetHost,
	PiRoamPrincipal,
	ThingId,
	ThingKind,
	ThingValue,
	ThingValueAt,
} from "@earendil-works/pi-roam/v1";
import { type ThingImplementArgs, type ThingImplementation, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MANAGE, type ManageOff } from "./tool-switches.ts";

/**
 * Registers tool switches kind `Kind` (declared by `toolSwitches` over `tools`) on the server, its switches value
 * `Switches` (`switchesValue`): read in `tools`' order and `manage` last, each once (a name the kind no longer knows
 * left out), a flip one switch, a made thing's switches its input's.
 */
export function serveToolSwitches<C extends Contract, I extends { readonly disabled: readonly string[] }, F>(
	host: FacetHost<PiRoamPrincipal>,
	Kind: ThingKind<C, I, F>,
	tools: readonly string[],
	Switches: ThingValue<ThingKind<C, I, F>, string[]>,
): void {
	const known = [...tools, MANAGE];
	const inOrder = (names: readonly string[]): string[] => known.filter((name) => names.includes(name));
	const implementation = {
		values: [Switches],
		implement: ({ thing, self }: ThingImplementArgs<C>) => {
			const switches = Switches.at(self, thing as never);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(off)),
				switchTool: async ({ tool, on }: { tool: string; on: boolean }, ctx: Ctx<PiRoamPrincipal>) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: string[] = [];
					await switches.update((off) => {
						written = inOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},
			};
		},
		making: async ({ thing, input }: { thing: ThingId; input: I }, ctx: Ctx<PiRoamPrincipal>) => {
			await Switches.start(thing as never, inOrder(input.disabled), ctx);
		},
	};
	// `Kind` is a kind `toolSwitches` declared: its members are `disabled` and `switchTool` (the switch's own name
	// checked by the kind's schema), which TypeScript can't follow through a contract generic over its switches; its
	// things' ids are `Switches`' (the value is the kind's own).
	thingServer(host, Kind, implementation as unknown as ThingImplementation<C, I, F>);
}

/** `MANAGED`'s members over one thing's `manageValue` (`Value.at(self, thing)`, in the kind's factory). */
export function serveManage(value: ThingValueAt<ManageOff>): {
	disabled(): ThingValueAt<ManageOff>["value"];
	switchTool(args: { readonly on: boolean }, ctx: Ctx<PiRoamPrincipal>): Promise<ManageOff>;
} {
	return {
		disabled: () => value.value,
		switchTool: async ({ on }, ctx) => {
			// `manage` is the only switch: a flip decides the switches off whole.
			const off: ManageOff = on ? [] : [MANAGE];
			await value.update(() => [...off], ctx);
			return off;
		},
	};
}
