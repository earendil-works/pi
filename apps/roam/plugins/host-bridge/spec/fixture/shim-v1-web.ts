// What the stand-in takes in place of `@earendil-works/pi-roam/v1/web` (`build.ts`): the page's moves in its history, which
// in Pi Roam go through its history owner.

/** Goes to `path` in a new history entry. */
export function navigate(path: string): void {
	history.pushState(null, "", path);
}

/** Goes to `path` in place of the current history entry. */
export function redirect(path: string): void {
	history.replaceState(null, "", path);
}

/** Puts `path` in place of the current history entry, exactly as given (Pi Roam's: page and modal route alike). */
export function replaceAddress(path: string): void {
	history.replaceState(null, "", path);
}
