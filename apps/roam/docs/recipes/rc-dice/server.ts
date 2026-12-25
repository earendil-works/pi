// The dice plugin on the server: the switches, a value per dice tools thing.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { DICE_SWITCHES, DiceToolsKind } from "./contract.ts";
import { dicePlugin } from "./plugin.ts";

/** The switches off, per dice tools thing. */
const DiceSwitches = dicePlugin.thingValue(DiceToolsKind, "switches", switchesValue(DICE_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, DiceToolsKind, DICE_SWITCHES, DiceSwitches);
});
