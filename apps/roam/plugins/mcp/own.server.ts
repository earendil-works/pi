// The mcp plugin's server-only parts the server kind and this Pi's mcp.json share: the file's declaration (`McpFile`,
// this Pi's `server/<name>/mcp.json` and its administrator's, kept as MCP server things by `pi-file.ts`) and a
// transport placed as stored (`placedTransport`).

import {
	type Caller,
	type Context,
	type Ctx,
	forbidden,
	invalid,
	map,
	obj,
	opt,
	type PiRoamPrincipal,
	unknown,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ConfigDisplay, defineConfigFile, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAnswer, machineAvailable, placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import type { McpTransport, McpTransportInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";
import { wrongProtocol } from "./services.ts";

/**
 * This Pi's `mcp.json` (pi's format, plain JSON): `mcpServers` maps each name to a raw entry, which the plugin checks one
 * by one (`pi-file-config.ts`), so one bad entry keeps the rest. Its root is closed: a misspelled `mcpServers` is a
 * problem of the file, never a file naming no server.
 */
export const McpFileSchema = obj({ mcpServers: opt(map(unknown())) });

/**
 * What `pi-roam config`, the agents' tool and reports may show: each server's name, as present. Whether it is on, and
 * why an entry was refused, reach output only through the keeper's value-free report.
 */
const MCP_DISPLAY: ConfigDisplay = { "/mcpServers/*": "present" };

/** This Pi's and its administrator's `mcp.json`: the keeper (`pi-file.ts`) reports per entry. */
export const McpFile = defineConfigFile({
	name: "mcp.json",
	format: "json",
	schema: McpFileSchema,
	display: MCP_DISPLAY,
	reporters: [mcpPlugin.id("keeper")],
});

/**
 * `transport` as stored: refused when an HTTP one's address doesn't parse (the schema checks its shape only) or is a
 * service's (`services.ts`) in clear text, and for
 * `caller` a stdio one in `workspace` unless the machine rule lets them use This device there (server code always
 * may); a stdio one's folder placed on This device (`placedLocation`: its spelling there, refused when missing), the
 * placement waiting under `context` (`ctx` by default).
 */
export async function placedTransport(
	transport: McpTransportInput,
	workspace: WorkspaceId,
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
	context: Context = ctx,
): Promise<McpTransport> {
	if (transport.kind === "http") {
		if (URL.canParse(transport.url)) {
			if (!wrongProtocol(transport.url)) return transport;
			throw invalid("args", "mcp: this service answers over HTTPS alone", {
				message: messages.message("needsHttps"),
			});
		}
		throw invalid("args", "mcp: the server's address is no web address", { message: messages.message("missingUrl") });
	}
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (caller.kind !== "server") {
		const answer =
			device === "" ? undefined : await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx);
		if (!machineAvailable(caller, answer)) throw needsDevice();
	}
	const { folder, ...rest } = transport;
	if (folder === undefined) return rest;
	if (device === "") throw needsDevice();
	// This device's one thing implements the machine interface.
	const at = await placedLocation(workspace, { machine: device as MachineId, folder }, ctx, context);
	return { ...rest, folder: at.folder };
}

/** The refusal of a stdio server whose caller may not use This device here, or where there is none. */
function needsDevice() {
	return forbidden("mcp: a stdio server runs a program on This device, which the caller may not use here", {
		message: messages.message("stdioNeedsDevice"),
	});
}
