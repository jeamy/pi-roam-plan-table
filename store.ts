// The tables' rows: each one's state, and the plan's versions beside it. Every change is an event the rules decide on in
// one transaction. Server code of this plugin only: it checks no caller.
import {
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { TableId } from "./contract.ts";
import { planTablePlugin } from "./plugin.ts";
import { type Event, NEW_DATA, reduce, stateOf } from "./rules.ts";

export const PlanStore = planTablePlugin.local("store", {
	version: 2,
	params: {},
	members: {
		states: queries(obj({ table: TableId, data: str() }), { one: obj({ table: TableId }), running: obj({}) }),
		/** A table's state (JSON). */
		read: method(obj({ table: TableId }), str()),
		/** Version `version` of the plan; empty where there is none. */
		plan: method(obj({ table: TableId, version: int() }), str()),
		/**
		 * Applies an event (JSON; `text`: the plan a person wrote, for `edit`) and answers the state after it; refused, or
		 * `""` for a late outcome of a turn.
		 */
		apply: method(obj({ table: TableId, event: str(), text: opt(str()) }), str()),
		clear: method(obj({ table: TableId })),
	},
});

const States = planTablePlugin.table("states", {
	version: 1,
	columns: { table: TableId, data: str(), running: int() },
	key: ["table"],
	indexes: { running: ["running", "table"] },
});
const Versions = planTablePlugin.table("versions", {
	version: 1,
	columns: { table: TableId, version: int(), text: str() },
	key: ["table", "version"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PlanStore, (_params, self) => {
		const states = self.table(States);
		const versions = self.table(Versions);
		return {
			states: self.queries(
				states,
				{ map: ({ table, data }) => ({ table, data }), reads: ["table", "data"] },
				{
					one: ({ table }: { table: TableId }) => query(States).where((row) => eq(row.table, table)),
					running: (_args: object) =>
						query(States)
							.where((row) => eq(row.running, 1))
							.orderBy((row) => row.table, "asc"),
				},
			),
			read: ({ table }, ctx) => self.tx(async (tx) => (await tx.get(states, { table }))?.data ?? NEW_DATA, ctx),
			plan: ({ table, version }, ctx) =>
				self.tx(async (tx) => (await tx.get(versions, { table, version }))?.text ?? "", ctx),
			apply: ({ table, event: json, text }, ctx) =>
				self.tx(async (tx) => {
					const event = JSON.parse(json) as Event;
					const state = stateOf((await tx.get(states, { table }))?.data ?? NEW_DATA);
					const plan = event.kind === "answered" ? event.answer.plan : event.kind === "edit" ? text : undefined;
					const next = reduce(state, event, epochNow());
					if (next === undefined) {
						if (event.kind === "answered" || event.kind === "failed") return "";
						throw invalid("args", `plan-table: ${event.kind} doesn't fit a table that is ${state.phase}`);
					}
					if (plan !== undefined && next.versions > state.versions)
						tx.put(versions, { table, version: next.versions, text: plan });
					const data = JSON.stringify(next);
					tx.put(states, { table, data, running: next.phase === "running" ? 1 : 0 });
					return data;
				}, ctx),
			clear: ({ table }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(states, { table });
					tx.deleteWhere(versions, (row) => eq(row.table, table));
					return null;
				}, ctx),
		};
	});
}
