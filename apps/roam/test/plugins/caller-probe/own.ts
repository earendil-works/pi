// What both facets serve (see `contract.ts`).

import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";

/** The methods, with the calls of `held` under way in one object. */
export function callers() {
	const held: (() => void)[] = [];
	return {
		name: async (ctx: Ctx<PiRoamPrincipal>) => nameOf(ctx),
		held: async (ctx: Ctx<PiRoamPrincipal>) => {
			await new Promise<void>((resolve) => held.push(resolve));
			return nameOf(ctx);
		},
		letGo: async () => {
			const waiting = held.splice(0);
			for (const release of waiting) release();
			return String(waiting.length);
		},
	};
}

function nameOf({ principal }: Ctx<PiRoamPrincipal>): string {
	return principal?.kind === "person" ? principal.name : (principal?.kind ?? "nobody");
}
