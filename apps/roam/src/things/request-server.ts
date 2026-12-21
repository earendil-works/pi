// Server registration and raising of request types declared by plugins.

import {
	type ComposeContext,
	type Context,
	type FacetSelf,
	type JsonValue,
	keyedEntries,
	type PersonId,
	type Reference,
	type RegistryTable,
	type TableItem,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Things } from "./contract.server.ts";
import type { Source } from "./contract.ts";
import { thingsPlugin } from "./plugin.ts";
import type { RaisedRequest } from "./request-contract.ts";
import type { RequestType } from "./request-type.ts";

export const RequestTypes = thingsPlugin.registry<readonly RequestType[], ReadonlyMap<string, TableItem<RequestType>>>(
	"request-types",
	{ version: 1 },
);

export function requestTypesOf(table: RegistryTable<readonly RequestType[]>, report: ComposeContext["report"]) {
	return keyedEntries(table, (types) => Object.fromEntries(types.map((type) => [type.name, type])), report);
}

/** Contributes a plugin's declarations to the server's request type registry. */
export function serveRequestTypes(self: FacetSelf, types: readonly RequestType[]): void {
	self.contribute(RequestTypes, types);
}

/** Raises a registered request type as trusted server code, with input checked again by the Things store. */
export function raiseAsServer<I>(
	things: Pick<Reference<typeof Things>, "raise">,
	type: RequestType<I>,
	args: {
		readonly workspace: WorkspaceId;
		readonly input: NoInfer<I> & JsonValue;
		readonly why: string;
		readonly by: Source;
		readonly key?: string;
		readonly lasts?: number;
		readonly to?: PersonId[];
	},
	ctx: Context,
): Promise<RaisedRequest> {
	return things.raise({ ...args, type: type.name }, ctx);
}
