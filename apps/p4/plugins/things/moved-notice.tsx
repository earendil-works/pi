// `MovedNotice` (target §8, "Moving a workspace"): what a drop that moved a workspace at once says, with its Undo (a
// move back), for a few seconds or until the page navigates; announced to screen readers. The app places it in its own
// layout (at the top of its tree, never over a composer). A stand-in until Elanor has a toast,
// rather than a toast of our own: built from Elanor's Card, Text and Button and `announce`; replaced by Elanor's toast
// when it comes.

import { announce, Button, Card, Stack, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useRoute } from "@earendil-works/p4/v1/web/kit";
import { useEffect, useEffectEvent, useRef } from "react";
import { page } from "./page-messages.ts";

/** How long a notice shows, in ms. */
const SHOWN_MS = 8000;

/** A moved workspace's notice, its Undo, and `onDone` once it goes (time, a navigation, or after Undo). */
export function MovedNotice({
	name,
	toName,
	onUndo,
	onDone,
}: {
	readonly name: string;
	readonly toName: string;
	readonly onUndo: () => void;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(page);
	const text = t("movedTo", name, toName);
	const element = useRef<HTMLDivElement>(null);
	const route = useRoute();
	const first = useRef(route);
	// The latest `onDone` for the timer and the route's change, read when they fire (never written during a render).
	const done = useEffectEvent(onDone);
	useEffect(() => {
		if (element.current !== null) announce(text, element.current);
		const timer = setTimeout(done, SHOWN_MS);
		return () => clearTimeout(timer);
	}, [text]);
	// Any navigation ends it: the place it spoke of is not the page any more.
	useEffect(() => {
		if (route !== first.current) done();
	}, [route]);
	return (
		<Card data-things-moved="" ref={element}>
			<Stack align="center" direction="row" gap="small">
				<Text>{text}</Text>
				<Button
					data-things-moved-undo=""
					hierarchy="secondary"
					onClick={() => {
						onUndo();
						onDone();
					}}
				>
					{t("moveUndo")}
				</Button>
			</Stack>
		</Card>
	);
}
