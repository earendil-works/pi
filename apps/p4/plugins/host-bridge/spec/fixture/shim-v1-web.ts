// What the stand-in takes in place of `@earendil-works/p4/v1/web` (`build.ts`): the page's two moves in its history,
// which in p4 go through its history owner.

/** Goes to `path` in a new history entry. */
export function navigate(path: string): void {
	history.pushState(null, "", path);
}

/** Goes to `path` in place of the current history entry. */
export function redirect(path: string): void {
	history.replaceState(null, "", path);
}
