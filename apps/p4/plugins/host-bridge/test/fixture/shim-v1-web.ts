// What the shared stand-in (`stand-in.ts`) takes in place of `@earendil-works/p4/v1/web` (`build.ts` aliases the module
// to this file): the page's two moves in its history, which in p4 go through its history owner (`page-history.ts`).

/** Goes to `path` in a new history entry. */
export function navigate(path: string): void {
	history.pushState(null, "", path);
}

/** Goes to `path` in place of the current history entry. */
export function redirect(path: string): void {
	history.replaceState(null, "", path);
}
