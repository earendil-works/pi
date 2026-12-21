// A document's live text on the page, as its view follows it: the session `useCollabText` opened (one per held
// document), and the text it shows, followed through the session's followers whether or not the editor is mounted
// (the rendered view, the comments' places).

import type { CollabText } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

/** The document's text, open (`useCollabText`'s answer once it is). */
export type OpenText = Extract<CollabText, { readonly kind: "open" }>;

/**
 * The text a session shows at one change: a new object at each change, also one that leaves the characters as they
 * were (a fold names them anew: the comments' anchors are placed again).
 */
export type Shown = { readonly text: OpenText["session"]["text"] };

/** The text `session` shows (see `Shown`): each change renders the caller once. */
export function useShownText(session: OpenText["session"]): Shown {
	const [shown, setShown] = useState<{ readonly session: OpenText["session"]; readonly at: Shown }>(() => ({
		session,
		at: { text: session.text },
	}));
	useEffect(() => {
		// What changed between the render and the follow is taken first; nothing changed, nothing renders.
		setShown((now) =>
			now.session === session && now.at.text === session.text ? now : { session, at: { text: session.text } },
		);
		return session.follow(() => setShown({ session, at: { text: session.text } }));
	}, [session]);
	// Another session (another held reference) shows its own text from its first render on.
	return shown.session === session ? shown.at : { text: session.text };
}
