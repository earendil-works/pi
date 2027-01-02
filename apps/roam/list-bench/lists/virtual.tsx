// Our own virtual list ("free range"): only rows near the view are in the page, and nothing writes the scroll position
// under a hand (`virtual/free-list.ts`).

import type { ListPlug, ListProps } from "../plug.ts";
import { shown, Virtual } from "./virtual/virtual.tsx";

function Native<R extends { readonly key: string }>(props: ListProps<R>) {
	return <Virtual {...props} wheel="native" />;
}

export default {
	about: "Virtual, free range: only rows near the view in the page; wrong heights, older rows and a growing answer move nothing, with no scroll write",
	List: Native,
	round: () => shown.list?.turned ?? false,
	following: () => shown.list?.following ?? true,
	layers: () => shown.list?.drawn ?? 0,
} satisfies ListPlug;
