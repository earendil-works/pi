// What a thing kind's mention names (target §18, "Thing kinds"): the thing, and the workspace it was mentioned from,
// where a click opens it. Shared by the page and the worker halves of `thingMention`.

import { obj, type Static, ThingId, WorkspaceId } from "@earendil-works/p4/v1";

/** What a thing's mention names: the workspace it was mentioned from and the thing. */
export const ThingSubject = obj({ workspace: WorkspaceId, thing: ThingId });

/** What a thing's mention names (see `ThingSubject`). */
export type ThingSubject = Static<typeof ThingSubject>;
