// Server code that sets a place up: a project (the coding plugin's workspace kind) below Pi for a person, with a
// document, and a session in a workspace with a model chosen. Trusted: it checks no caller (the things layer checks the
// makes).
import {
	type Context,
	type FolderPath,
	type PersonId,
	type Reference,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, type Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";

/** Makes the project "Home" below Pi for person `owner`, working in `folder`, with the document "Groceries"; their ids. */
export async function setUpHome(
	things: Reference<typeof Things>,
	{ owner, folder }: { owner: PersonId; folder: FolderPath },
	ctx: Context,
): Promise<{ readonly home: WorkspaceId; readonly document: DocumentId }> {
	const pi = await things.pi({}, ctx);
	const by = { kind: "person", person: owner } as const; // made for them: their maker's row makes them its Admin
	const input = { folder }; // the project's sessions start there, on this device
	const { workspace: home } = await makeWorkspace(things, Project, { workspace: pi, name: "Home", input, by }, ctx);
	const { thing: document } = await makeThing(
		things,
		DocumentKind,
		{ workspace: home, name: "Groceries", input: {}, by },
		ctx,
	);
	return { home, document };
}

/** Makes session `name` in `workspace` for person `owner`, its agents on `model`; its id. */
export async function startSession(
	things: Reference<typeof Things>,
	{ workspace, name, owner, model }: { workspace: WorkspaceId; name: string; owner: PersonId; model: ModelChoice },
	ctx: Context,
): Promise<SessionId> {
	const by = { kind: "person", person: owner } as const;
	const { workspace: session } = await makeWorkspace(
		things,
		SessionWorkspace,
		{ workspace, name, input: { model }, by },
		ctx,
	);
	return sessionOf(session); // a session's workspace is the session
}
