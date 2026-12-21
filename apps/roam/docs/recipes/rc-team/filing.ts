// Server code making things: a document filed in a workspace the plugin was told about, as the plugin.
import type { Context, Reference, Source, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, type Things } from "@earendil-works/pi-roam/v1/server";
import { teamPlugin } from "./plugin.ts";

/** Who the plugin's own makes are by: the plugin (an automated source, cleaned up with it). */
const BY: Source = { kind: "plugin", plugin: teamPlugin.name };

/** Files a document named `name` with first text `markdown` in `workspace`; answers its id. */
export async function fileDocument(
	things: Reference<typeof Things>,
	{ workspace, name, markdown }: { readonly workspace: WorkspaceId; readonly name: string; readonly markdown: string },
	ctx: Context,
): Promise<DocumentId> {
	const { thing } = await makeThing(things, DocumentKind, { workspace, name, input: { markdown }, by: BY }, ctx);
	return thing;
}
