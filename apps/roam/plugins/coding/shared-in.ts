// What the person shared into a phone app (`useSharedIn`), brought to a new session's composer: the page goes to the
// app's start screen, and its composer takes the words and the files as if typed and picked there. Never sent: the
// person sends.

import { homePath, navigate } from "@earendil-works/pi-roam/v1/web";
import { useSharedIn } from "@earendil-works/pi-roam/v1/web/host-bridge";
import type { ComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { CodingApp } from "./plugin.ts";

/** The start composer's block, which takes what was shared where one shows. */
const START = "[data-coding-start-composer]";

/** Held for the page's life: goes to the start screen for something shared in, unless a start composer shows. */
export function SharedInHold() {
	const shared = useSharedIn();
	useEffect(() => {
		if (shared !== undefined && document.querySelector(START) === null) navigate(homePath([], CodingApp));
	}, [shared]);
	return null;
}

/** Puts what was shared in into the start composer `composer`, once it can take files where there are some. */
export function useTakeShared(composer: ComposerHandle | null): void {
	const shared = useSharedIn();
	useEffect(() => {
		if (shared !== undefined) composer?.takeShared?.(shared);
	}, [shared, composer]);
}
