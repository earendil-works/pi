// `TopBarSlot` (the token is `/v1/web`'s, `contract.web.ts`): the top view's controls in the top bar. The frame holds
// the slot (`SlotProvider`): where the open View sheet's "This tab" section is, and how many slots are mounted, so the
// phone's View button shows when the top view put something there. A slot portals its children into that section while
// the sheet is open and renders nothing otherwise.

import { createPortal } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

/** The frame's slot: the "This tab" section's element while the View sheet is open, and the mounted slots' count. */
type Slot = {
	readonly target: HTMLElement | null;
	readonly filled: boolean;
	readonly mount: () => () => void;
};

/** No frame around: a slot shows nothing and counts nowhere. */
const NO_SLOT: Slot = { target: null, filled: false, mount: () => () => {} };

const SlotContext = createContext<Slot>(NO_SLOT);

/** The slot around the page: `target` is where open slots render; the answer says whether any slot is mounted. */
export function SlotProvider({
	target,
	children,
}: {
	readonly target: HTMLElement | null;
	readonly children: ReactNode;
}) {
	const [mounted, setMounted] = useState(0);
	// One function for the frame's life: a slot's effect mounts it once, not again at every count.
	const mount = useCallback(() => {
		setMounted((count) => count + 1);
		return () => setMounted((count) => count - 1);
	}, []);
	const slot = useMemo<Slot>(() => ({ target, filled: mounted > 0, mount }), [target, mounted, mount]);
	return <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>;
}

/** Whether a slot is mounted under the frame: the phone's View sheet has a "This tab" section. */
export function useSlotFilled(): boolean {
	return useContext(SlotContext).filled;
}

/** A slot: its children in the View sheet's "This tab" while it is open, nothing otherwise. */
export function TopBarSlotPart({ children }: { readonly children: ReactNode }) {
	const { target, mount } = useContext(SlotContext);
	useEffect(() => mount(), [mount]);
	return target === null ? null : createPortal(children, target);
}
