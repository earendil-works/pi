// Every message stays, as in Vercel's AI Elements: all rows the page holds are drawn, in an ordinary scroller that follows its end until
// the reader scrolls up. Older pages come in above it; what holds the reader then is the browser's own scroll anchoring, or nothing.

import { useLayoutEffect, useRef, useState } from "react";
import type { ListPlug, ListProps } from "../plug.ts";
import { byHand } from "./hand.ts";
import { Rows } from "./rows.tsx";
import styles from "./stays.module.css";

/** Older entries are asked for within this many views of the top. */
const AHEAD = 3;

export function Stays<R extends { readonly key: string }>(props: ListProps<R>) {
	const scroller = useRef<HTMLDivElement>(null);
	const box = useRef<HTMLDivElement>(null);
	const follows = useRef(true);
	const last = useRef(0);
	const latest = useRef(props);
	const [away, setAway] = useState(false);
	const ask = () => {
		const element = scroller.current!;
		if (latest.current.earlier && element.scrollTop < AHEAD * element.clientHeight) latest.current.onEarlier();
	};
	useLayoutEffect(() => {
		latest.current = props;
		ask();
	});
	useLayoutEffect(() => {
		const element = scroller.current!;
		latest.current.scrollerRef?.(element);
		const grows = new ResizeObserver(() => {
			if (follows.current) element.scrollTop = element.scrollHeight;
		});
		grows.observe(element);
		grows.observe(box.current!);
		element.scrollTop = element.scrollHeight;
		return () => {
			grows.disconnect();
			latest.current.scrollerRef?.(null);
		};
	}, []);
	const onScroll = () => {
		const element = scroller.current!;
		const top = element.scrollTop;
		const end = element.scrollHeight - element.clientHeight - top;
		if (end <= 4) follows.current = true;
		else if (top < last.current && byHand()) follows.current = false;
		last.current = top;
		setAway(!follows.current);
		ask();
	};
	return (
		<div className={styles.list}>
			<div className={styles.scroller} data-transcript-scroller="" onScroll={onScroll} ref={scroller} tabIndex={-1}>
				<Rows {...props} box={box} />
			</div>
			<button
				className={styles.toEnd}
				data-shown={away ? "" : undefined}
				data-transcript-to-end=""
				onClick={() => {
					follows.current = true;
					scroller.current!.scrollTo({ top: scroller.current!.scrollHeight });
				}}
				type="button"
			>
				↓
			</button>
		</div>
	);
}

export default {
	about: "Every message stays (Vercel's way): all loaded rows drawn, nothing but the browser's own anchoring",
	List: Stays,
} satisfies ListPlug;
