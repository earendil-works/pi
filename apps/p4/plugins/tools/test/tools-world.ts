// The tools plugin's tests' world: its server facet beside the things plugin's (`kindServer`), and what its cases read
// and write there: Pi's seeded coding tools, a thing's stored switches, a switch flipped by an Editor of Pi.

import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { type KindServer, kindServer } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { type CodingTool, type CodingToolsId, CodingToolsKind } from "../contract.ts";
import toolsServer, { CodingToolsStore } from "../server.ts";

/** The tools plugin's server facet and the things plugin's on a test host. */
export type ToolsWorld = KindServer<typeof CodingToolsKind>;

/** Starts the tools plugin's world (its worker facet built from the plugin's root). */
export function toolsWorld(): Promise<ToolsWorld> {
	const root = fileURLToPath(new URL("../", import.meta.url));
	return kindServer({ name: "pi.tools", root, server: toolsServer }, CodingToolsKind, context);
}

/** Pi's seeded coding tools in `n`, once made. */
export async function seeded(n: ToolsWorld): Promise<CodingToolsId> {
	const one = await n.host.get(OneThing, { kind: CodingToolsKind.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("the seeded coding tools", context));
	return ids.thing(thing, CodingToolsKind);
}

/** Coding tools `thing`'s switched-off tools as stored in `n` (`undefined`: no row). */
export async function stored(n: ToolsWorld, thing: CodingToolsId): Promise<readonly CodingTool[] | undefined> {
	const store = await n.host.get(CodingToolsStore, {}, context);
	return (await store.disabled.ofCodingTools.page({ codingTools: thing }, 1, context)).items[0];
}

/** Switches off each of `tools` of coding tools `thing` in Pi, one after another, as a new Editor of Pi. */
export async function switchOff(n: ToolsWorld, thing: CodingToolsId, tools: CodingTool[]): Promise<void> {
	const kim = await n.person("Kim");
	await n.holding(kim, n.pi, thing, async (ref, ctx) => {
		for (const tool of tools) await withTicks(ref, "edit")!.switchTool({ tool, on: false }, ctx);
	});
}
