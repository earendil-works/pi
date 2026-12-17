// The port forwards parts embedded in a session's Settings pane.

import type { SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import type { ForwardId, PortsId } from "./contract.ts";

const portsWeb = plugin("pi.ports");

/** A session limits forwards to its own agents. A workspace lists all its visible forwards. */
type PortForwardsScope =
	| { readonly session: SessionId; readonly workspace?: never }
	| { readonly workspace: WorkspaceId; readonly session?: never };

/** Lists forwards in the given scope, with the host supplying detail navigation. */
export const SessionPortForwards = portsWeb.component<
	PortForwardsScope & {
		readonly ports: PortsId;
		readonly readOnly: boolean;
		readonly onForward: (machine: MachineId, forward: ForwardId) => void;
	}
>("session-forwards");

/** Counts the same forwards across the scope's visible machines. */
export const SessionPortForwardCount = portsWeb.component<
	PortForwardsScope & {
		readonly ports: PortsId;
		readonly children: (count: number | undefined) => ReactNode;
	}
>("session-forward-count");

/** Shows the selected forward in scope, with the host supplying the heading and navigation. */
export const SessionPortForward = portsWeb.component<
	PortForwardsScope & {
		readonly ports: PortsId;
		readonly readOnly: boolean;
		readonly machine: MachineId;
		readonly forward: ForwardId;
		readonly heading: (title: string, subtitle?: string) => ReactNode;
		readonly onClosed: () => void;
	}
>("session-forward");
