// The virtual list with the wheel taken by the page ("held wheel", `virtual/free-list.ts`): position and rows change in the same frame.

import type { ListPlug, ListProps } from "../plug.ts";
import { shown, Virtual } from "./virtual/virtual.tsx";

function Held<R extends { readonly key: string }>(props: ListProps<R>) {
	return <Virtual {...props} wheel="held" />;
}

export default {
	about: "Virtual, held wheel: as `virtual`, and the page takes the trackpad's wheel itself, so what isn't painted can't be scrolled to",
	List: Held,
	round: () => shown.list?.turned ?? false,
	following: () => shown.list?.following ?? true,
	layers: () => shown.list?.drawn ?? 0,
} satisfies ListPlug;
