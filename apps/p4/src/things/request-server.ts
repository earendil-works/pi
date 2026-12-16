// Server registration of request types declared by plugins.

import {
	type ComposeContext,
	type FacetSelf,
	keyedEntries,
	type RegistryTable,
	type TableItem,
} from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";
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
