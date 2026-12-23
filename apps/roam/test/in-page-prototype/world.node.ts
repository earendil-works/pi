// What the component tests of the prototype do in the test process: they import it and call it from the page.

import { BACKGROUND_CONTEXT as context, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { caseServer } from "../../src/api/v1/testing/in-page/case-server.ts";
import { homeFolder as folderOf } from "../home-folder.ts";

/** A real folder `name` in This device's home. */
export async function homeFolder(name: string): Promise<string> {
	return folderOf(caseServer(), name);
}

/** A faux model provider `name` at `workspace`, made by `person`. */
export async function modelProvider(workspace: WorkspaceId, person: PersonId, name: string): Promise<string> {
	return testModelProvider(caseServer(), { workspace, by: { kind: "person", person, name: "Anna" }, name }, context);
}
