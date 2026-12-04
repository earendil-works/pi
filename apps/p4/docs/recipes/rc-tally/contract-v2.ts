// The tally kind's next version (recipes.md, "A kind's next version"): a Reset tick for people and its method. In a
// real plugin this replaces `TallyKind` in contract.ts, and server.ts implements `reset`.
import { obj } from "@earendil-works/p4/v1";
import { TallyKind as TallyKindV1 } from "./contract.ts";
import { messages } from "./messages.ts";

/** Version 2: what version 1 had, plus `reset` behind the people-only tick Reset. */
export const TallyKind = TallyKindV1.evolve(
	(e) =>
		e
			.addMethod("reset", obj({}), obj({}))
			.addTick("clear", { label: messages.message("tickClear"), gives: ["reset"] }),
	{ for: { clear: "people" } },
);
