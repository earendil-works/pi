// A decline belongs to the Coding frame. Leaving the list or refreshing a page must not cancel or resend it.

import { Request } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import type { Decline, InboxData } from "./inbox-data.ts";

const UNDO_MS = 5_000;

export function InboxDeclines({ inbox }: { readonly inbox: InboxData }) {
	return inbox.declines.items.map((item) =>
		item.phase === "failed" ? null : <Pending key={item.request} item={item} inbox={inbox} />,
	);
}

function Pending({ item, inbox }: { readonly item: Decline; readonly inbox: InboxData }) {
	const { request, phase } = item;
	const {
		declines: { update },
		connected,
		refresh,
		serverRevision,
	} = inbox;
	useEffect(() => {
		if (phase !== "undo") return;
		const timer = setTimeout(() => update(request, item, "sending"), UNDO_MS);
		return () => clearTimeout(timer);
	}, [request, item, phase, update]);

	// Only acquire the request after Undo expires. Recheck the invitation before replying, since a
	// group request can still be open after this person answered it in another tab or on another device.
	const hold = useHeld(Request, phase === "sending" ? { request } : undefined, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { run } = useAction(held);
	const started = useRef(false);
	useEffect(() => {
		if (phase !== "sending" || started.current || (connected && hold.kind === "loading")) return;
		const view = held?.can.view;
		const respond = held?.can.respond;
		if (!connected || !view || !respond) {
			update(request, item, "failed");
			return;
		}
		started.current = true;
		void run(async (ctx) => {
			const fresh = await view.read({}, ctx);
			if (fresh.outcome || fresh.youAnswered || fresh.youDeclined) return true;
			if (!fresh.canAnswer) return false;
			await respond.decline({}, ctx);
			return true;
		}).then((reply) => {
			update(request, item, reply.kind === "done" && reply.value ? undefined : "failed");
			refresh(serverRevision);
		});
	}, [phase, connected, hold.kind, held, run, request, item, update, refresh, serverRevision]);
	return null;
}
