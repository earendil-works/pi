// The browser's prompt that makes an app of Pi, as the page opens it (`install-prompt-head.ts` keeps it).

import { useSyncExternalStore } from "react";
import { INSTALL_PROMPT } from "./install-prompt-head.ts";

/** The event the browser offers its prompt with: `prompt` opens it once, at a press. */
type PromptEvent = Event & { prompt(): Promise<{ readonly outcome: "accepted" | "dismissed" }> };

/** The page's window with what the head script kept. */
const page = () => window as unknown as { [kept: string]: PromptEvent | undefined };

/**
 * Opens the browser's prompt and answers whether the person took it; `undefined` while the browser offers none. An offer
 * is good for one press; the browser makes another when it wants to.
 */
export function useInstallPrompt(): (() => Promise<boolean>) | undefined {
	const offered = useSyncExternalStore(subscribe, () => page()[INSTALL_PROMPT]);
	if (offered === undefined) return undefined;
	return async () => {
		try {
			return (await offered.prompt()).outcome === "accepted";
		} finally {
			// The browser may have made the next offer meanwhile.
			if (page()[INSTALL_PROMPT] === offered) page()[INSTALL_PROMPT] = undefined;
			dispatchEvent(new Event(INSTALL_PROMPT));
		}
	};
}

function subscribe(changed: () => void): () => void {
	addEventListener(INSTALL_PROMPT, changed);
	return () => removeEventListener(INSTALL_PROMPT, changed);
}
