// Home's look for other pages: the components drawing `contract.web.ts`'s tokens, which the web facet contributes (and
// its tests give page stand-ins).

import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { Act } from "./act.tsx";
import { Mini } from "./act-mini.tsx";
import { BuildingLogo } from "./building-logo.tsx";
import * as tokens from "./contract.web.ts";
import { GlobalThingsOf } from "./global-things.ts";
import { Hero } from "./hero.tsx";
import { MarkFlight } from "./mark-flight.ts";
import { ProviderChoice } from "./provider-choice.tsx";
import { SquareGroup } from "./square-group.tsx";
import { ProviderSquare, SlotSquare, ThingSquare } from "./thing-square.tsx";

/** Every token of Home's page contract with its component. */
export const HOME_COMPONENTS = [
	componentOf(tokens.ThingSquare, ThingSquare),
	componentOf(tokens.ProviderSquare, ProviderSquare),
	componentOf(tokens.SlotSquare, SlotSquare),
	componentOf(tokens.SquareGroup, SquareGroup),
	componentOf(tokens.Act, Act),
	componentOf(tokens.Mini, Mini),
	componentOf(tokens.Hero, Hero),
	componentOf(tokens.BuildingLogo, BuildingLogo),
	componentOf(tokens.ProviderChoice, ProviderChoice),
	componentOf(tokens.GlobalThingsOf, GlobalThingsOf),
	componentOf(tokens.MarkFlight, MarkFlight),
];
