// The port forwards parts embedded in a session's Settings pane.

import type { SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import type { ForwardId, PortsId } from "./contract.ts";

const portsWeb = plugin("pi.ports");

/** Lists the forwards opened by the session's agents, with the host supplying detail navigation. */
export const SessionPortForwards = portsWeb.component<{
	readonly session: SessionId;
	readonly ports: PortsId;
	readonly readOnly: boolean;
	readonly onForward: (machine: MachineId, forward: ForwardId) => void;
}>("session-forwards");

/** Counts the same agent-opened forwards across the session's visible machines. */
export const SessionPortForwardCount = portsWeb.component<{
	readonly session: SessionId;
	readonly ports: PortsId;
	readonly children: (count: number | undefined) => ReactNode;
}>("session-forward-count");

/** Shows the selected forward belonging to the session, with the host supplying the heading and navigation. */
export const SessionPortForward = portsWeb.component<{
	readonly session: SessionId;
	readonly ports: PortsId;
	readonly readOnly: boolean;
	readonly machine: MachineId;
	readonly forward: ForwardId;
	readonly heading: (title: string, subtitle?: string) => ReactNode;
	readonly onClosed: () => void;
}>("session-forward");
