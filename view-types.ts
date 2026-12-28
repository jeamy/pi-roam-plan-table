// What the table's page parts are given of the table.
import type { ThingViewProps } from "@earendil-works/pi-roam/v1/web";
import type { TableKind } from "./contract.ts";

export type TableProps = ThingViewProps<typeof TableKind, ["data"]>;
export type Held = TableProps["held"];
export type Write = NonNullable<Held["can"]["write"]>;

export const numbers = (from: number, to: number) =>
	Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => from + at);
