// Ported: only `ArtifactInfo` of the source schemas file is needed here.
import { int, obj, type Static, str, union } from "@earendil-works/p3/v1";
import { literal } from "./schema.ts";

/** One version of an artifact: the artifact tool's result details and the artifacts plugin's index entries. */
export const ArtifactInfoSchema = obj({
	name: str({ pattern: "^[a-z0-9][a-z0-9_-]{0,63}$" }),
	title: str(),
	type: union([literal("html"), literal("svg"), literal("markdown"), literal("text")]),
	version: int({ min: 1 }),
});
export type ArtifactInfo = Static<typeof ArtifactInfoSchema>;
