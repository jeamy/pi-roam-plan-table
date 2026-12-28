import {
	type Ctx,
	defineFacet,
	epochNow,
	type PiRoamPrincipal,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { SeatsPlace, TableKind } from "./contract.ts";
import { serveDrive } from "./drive.ts";
import { Homes, serveHomes } from "./homes.ts";
import { planTablePlugin } from "./plugin.ts";
import { type Event, NEW_DATA, seatOf, stateOf } from "./rules.ts";
import { PlanStore, serveStore } from "./store.ts";

const PLUGIN = { kind: "plugin", plugin: planTablePlugin.name } as const;

/** How long a button waits for a session it stops or tells something. */
const REACH_MS = 10_000;

export default defineFacet((host) => {
	serveStore(host);
	serveHomes(host);
	serveDrive(host);
	workspaceServer(host, SeatsPlace, { making: async ({ input }) => ({ private: input.private === true }) });
	thingServer(host, TableKind, {
		implement: ({ thing: table, caller, self }) => {
			const store = self.get(PlanStore, {});
			const runtime = self.registry(ServerRuntime);
			const rows = self.liveQuery(store.states.one, { table }, { first: 1 });
			type C = Ctx<PiRoamPrincipal>;
			const apply = async (event: Event, ctx: C) =>
				stateOf(await store.apply({ table, event: JSON.stringify(event) }, ctx));
			const control = (session: string, ctx: C, act: (session: SessionId, root: C) => Promise<unknown>) =>
				// The change is made; a session put away meanwhile has nothing left to stop or to tell.
				runtime.value.host
					.root((root) => act(session as SessionId, root), withAbortSignal(AbortSignal.timeout(REACH_MS), ctx))
					.catch(() => undefined);
			/** Stops the agent whose turn it was. */
			const halt = async (event: Event, ctx: C) => {
				const before = stateOf(await store.read({ table }, ctx));
				const after = await apply(event, ctx);
				const session = before.seats[seatOf(before)]?.session ?? "";
				if (before.phase === "running" && session !== "")
					await control(session, ctx, async (at, root) =>
						(await root.get(SessionControl, { session: at })).stop({}, root),
					);
				return after;
			};
			return {
				data: () =>
					self.derive(
						[rows],
						([
							{
								rows: [row],
							},
						]) => row?.data ?? NEW_DATA,
					),
				plan: ({ version }, ctx) => store.plan({ table, version }, ctx),
				start: async ({ brief, models, rounds }, ctx) => {
					const startedBy = caller.kind === "agent" ? caller.session : "";
					await apply({ kind: "start", brief, models, rounds, startedBy }, ctx);
					return null;
				},
				note: async ({ text }, ctx) => {
					await apply({ kind: "note", text }, ctx);
					return null;
				},
				suggest: async ({ version, quote, text }, ctx) => {
					await apply({ kind: "note", text, quote, version }, ctx);
					return null;
				},
				edit: async ({ base, text }, ctx) => {
					await store.apply({ table, event: JSON.stringify({ kind: "edit", base } satisfies Event), text }, ctx);
					return null;
				},
				pause: async (ctx) => {
					await halt({ kind: "pause" }, ctx);
					return null;
				},
				resume: async (ctx) => {
					await apply({ kind: "resume" }, ctx);
					return null;
				},
				skip: async (ctx) => {
					await apply({ kind: "skip" }, ctx);
					return null;
				},
				reseat: async ({ model }, ctx) => {
					await apply({ kind: "reseat", model }, ctx);
					return null;
				},
				more: async ({ rounds }, ctx) => {
					await apply({ kind: "more", rounds }, ctx);
					return null;
				},
				accept: async ({ version }, ctx) => {
					const { startedBy } = await halt({ kind: "accept", version }, ctx);
					if (startedBy !== "")
						await control(startedBy, ctx, async (session, root) =>
							(await root.get(SessionControl, { session })).send(
								{
									text:
										`The user accepted version ${version} of the plan at the plan table ${table}. ` +
										"Read it with w1__plan_table__table__read.",
									author: { ...PLUGIN, name: "Plan-Tisch" },
									requestId: `${table}:accepted:${epochNow()}`,
								},
								root,
							),
						);
					return null;
				},
			};
		},
		/** The agents' sessions are made in the name of the person who made the table, else in the plugin's. */
		making: async ({ thing: table, workspace, by }, ctx) => {
			const maker = JSON.stringify(by.kind === "person" ? by : PLUGIN);
			await (await ctx.get(Homes, {})).set({ table, workspace, by: maker }, ctx);
		},
		deleted: async (table, ctx) => {
			await (await ctx.get(PlanStore, {})).clear({ table }, ctx);
			await (await ctx.get(Homes, {})).clear({ table }, ctx);
		},
	});
});
