// Sail with the wheel held by the page (`held-wheel.ts`): the list is sail's, untouched.
import { useLayoutEffect, useRef } from "react";
import type { ListPlug, ListProps } from "../plug.ts";
import { endTop, startTop } from "./glide/edges.ts";
import { HeldWheel } from "./held-wheel.ts";
import sail from "./sail.tsx";

function SailHeld<R extends { readonly key: string }>(props: ListProps<R>) {
	const scroller = useRef<HTMLElement | null>(null);
	const { scrollerRef } = props;
	useLayoutEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const wheel = new HeldWheel(element, {
			at: () => element.scrollTop,
			range: () => [startTop(element), endTop(element)],
			// A plain scroll, as Safari's own would be: the list hears the wheel and the scroll, and takes them for the reader's.
			go: (at) => {
				element.scrollTop = at;
			},
		});
		const cancel = () => wheel.cancel();
		for (const type of CANCELS) addEventListener(type, cancel, { capture: true, passive: true });
		return () => {
			for (const type of CANCELS) removeEventListener(type, cancel, { capture: true });
			wheel.stop();
		};
	}, []);
	return (
		<sail.List
			{...props}
			scrollerRef={(element) => {
				scroller.current = element;
				scrollerRef?.(element);
			}}
		/>
	);
}

/** Another way to move the list takes it from the wheel. */
const CANCELS = ["pointerdown", "keydown", "touchstart"] as const;

export default {
	...sail,
	styledAs: "sail",
	about: "Sail with the wheel held by the page: the same rows and list, moved in the frame that paints them",
	List: SailHeld,
} satisfies ListPlug;
