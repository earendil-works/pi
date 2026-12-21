// The Inbox's revision (`RequestInbox.revision`): the requests' part (a person's newest change and the last deletion of
// requests by a removal) and the access revision (roles, places, policy: who may read what), joined. The page tells the
// two apart: a change of access alone may hide what a request showed, so nothing read before it stays shown.

/**
 * The revision for a person's newest request change `newest` (none: no requests), the last deletion `deleted` and the
 * access revision `access`.
 */
export function inboxRevision(newest: string | undefined, deleted: string, access: string): string {
	return newest === undefined ? "" : `${newest}.${deleted}:${access}`;
}

/** The access part of an Inbox revision (`""` for a person with no requests): no part holds a colon (ids). */
export function accessOf(revision: string): string {
	return revision.slice(revision.indexOf(":") + 1);
}
