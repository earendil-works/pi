// The dice tools (`acme.dice.tools`): the set a place's agents get them from, one switch per tool. One is seeded in Pi
// with every switch on; a place overrides it (Override here) or takes it out (Disable here). Data only: every facet
// imports it.
import { type IdOf, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { dicePlugin } from "./plugin.ts";

/** The switches, each its tool's last part (`acme__dice__tools__roll`), in the order Settings shows them. */
export const DICE_SWITCHES = ["roll", "pick"] as const;

/** The dice tools: which of them are off, who switches them, and the one in Pi. */
export const DiceToolsKind = dicePlugin.thing("tools", toolSwitches(DICE_SWITCHES, "Dice tools"));

/** A dice tools thing's id. */
export type DiceToolsId = IdOf<typeof DiceToolsKind>;
export const DiceToolsId = str<DiceToolsId>();
