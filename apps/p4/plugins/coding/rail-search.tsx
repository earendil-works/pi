// The rail's Search button opens the command menu, with the same contributions as the keyboard shortcut.

import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import { useContext } from "react";
import { RailDisplay } from "./app-frame.tsx";

/** The drawer closes before the menu opens. The button token renders nothing when no plugin provides it. */
export function SearchSection() {
	const frame = useContext(RailDisplay);
	return <CommandMenuButton onPress={frame.kind === "drawer" ? frame.close : undefined} />;
}
