// Server code making things: a notebook filed in a workspace the plugin was told about, as the plugin.
import type { Context, NotebookId, PluginName, Reference, Source, WorkspaceId } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1";
import { makeThing, type Things } from "@earendil-works/p4/v1/server";

/** Who the plugin's own makes are by: the plugin (an automated source, cleaned up with it). */
// Its own package name: the name the base discovers it by.
const BY: Source = { kind: "plugin", plugin: "@earendil-works/p4-team" as PluginName };

/** Files a notebook named `name` with first note `text` in `workspace`; answers its id. */
export async function fileNotebook(
	things: Reference<typeof Things>,
	{ workspace, name, text }: { readonly workspace: WorkspaceId; readonly name: string; readonly text: string },
	ctx: Context,
): Promise<NotebookId> {
	const { thing } = await makeThing(things, NotesKind, { workspace, name, input: { text }, by: BY }, ctx);
	return thing;
}
