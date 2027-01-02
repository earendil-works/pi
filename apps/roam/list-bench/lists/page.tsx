// A control: the whole chat laid out from the start, and the page itself scrolls. Nothing but following the end.

import { useLayoutEffect, useRef } from "react";
import type { ListPlug, ListProps } from "../plug.ts";
import { byHand } from "./hand.ts";
import { Rows } from "./rows.tsx";
import styles from "./stays.module.css";

let follows = true;

function Page<R extends { readonly key: string }>(props: ListProps<R>) {
	const box = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const page = document.scrollingElement!;
		let last = 0;
		const grows = new ResizeObserver(() => {
			if (follows) page.scrollTop = page.scrollHeight;
		});
		grows.observe(box.current!);
		const onScroll = () => {
			const top = page.scrollTop;
			if (page.scrollHeight - page.clientHeight - top <= 4) follows = true;
			else if (top < last && byHand()) follows = false;
			last = top;
		};
		addEventListener("scroll", onScroll, { passive: true });
		page.scrollTop = page.scrollHeight;
		return () => {
			grows.disconnect();
			removeEventListener("scroll", onScroll);
		};
	}, []);
	return (
		<div className={styles.page}>
			<Rows {...props} box={box} />
		</div>
	);
}

export default {
	about: "Control: every row of the chat from the start, the page's own scrolling",
	List: Page,
	all: true,
	page: true,
	following: () => follows,
} satisfies ListPlug;
