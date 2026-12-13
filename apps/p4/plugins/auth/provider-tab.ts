// The provider's page in a new tab, opened by the press that starts a browser sign-in (`sign-in-form.tsx`): a blank tab
// opened in the click itself (a popup blocker allows only that), pointed at the provider's address once the attempt
// shows it, closed when the attempt shows anything else first (a device code, a question it asks in place, its end)
// or its start fails. A browser or host that refuses the tab gives none: the address's link row stays the way there.

import { useEffect, useRef, useState } from "react";
import type { Attempt, AttemptId } from "./contract.ts";

/** The tab of the press under way: opened, then waiting for its attempt. */
export type ProviderTab = {
	/** Opens a blank tab now, in the press's click (nothing when the browser refuses one). */
	open(): void;
	/** The press's attempt started: its address goes to the tab. */
	waitFor(attempt: AttemptId): void;
	/** The press's start failed: the tab, still blank, closes. */
	drop(): void;
};

/** The tab of the form's press, following `shown`, the person's attempt the form shows. */
export function useProviderTab(shown: Attempt | undefined): ProviderTab {
	const held = useRef<Window | undefined>(undefined);
	// The press's attempt, once its start answered: the tab follows it from then on.
	const [pending, setPending] = useState<AttemptId | undefined>(undefined);
	const [tab] = useState<ProviderTab>(() => ({
		open: () => {
			held.current?.close();
			setPending(undefined);
			const opened = window.open("about:blank", "_blank");
			if (opened !== null) {
				// The provider's page gets no handle on this page.
				opened.opener = null;
			}
			held.current = opened ?? undefined;
		},
		waitFor: (attempt) => {
			if (held.current !== undefined) setPending(attempt);
		},
		drop: () => {
			held.current?.close();
			held.current = undefined;
		},
	}));
	useEffect(() => {
		const now = held.current;
		if (now === undefined || pending === undefined || shown?.attempt !== pending) return;
		const address = shown.notices.find((notice) => notice.type === "auth_url");
		if (address?.type === "auth_url") {
			if (!now.closed) now.location.href = address.url;
			held.current = undefined;
		} else if (showsOtherFirst(shown)) {
			now.close();
			held.current = undefined;
		}
	}, [shown, pending]);
	// A tab still blank goes with the form.
	useEffect(() => () => held.current?.close(), []);
	return tab;
}

/** Whether `attempt` shows something other than an address before one: a device code, a question asked in place, its end. */
function showsOtherFirst(attempt: Attempt): boolean {
	if (attempt.status !== "working") return true;
	if (attempt.notices.some((notice) => notice.type === "device_code")) return true;
	const { prompt } = attempt;
	return prompt !== null && !(prompt.type === "select" && prompt.default !== undefined);
}
