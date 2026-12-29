import {
	type Ctx,
	defineFacet,
	epochNow,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { SeatsPlace, TableKind } from "./contract.ts";
import { locationOf, serveDrive } from "./drive.ts";
import { Homes, serveHomes } from "./homes.ts";
import { planTablePlugin } from "./plugin.ts";
import { type Event, NEW_DATA, seatOf, stateOf, type TableState } from "./rules.ts";
import { type Saved, savePlan } from "./save.ts";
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
		implement: ({ thing: table, workspace, caller, self }) => {
			const store = self.get(PlanStore, {});
			const runtime = self.registry(ServerRuntime);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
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
			/** Writes `version` into the file at `path` where the agents work, as the caller, and keeps what came of it. */
			const saveAs = async (state: TableState, version: number, path: string, overwrite: boolean, ctx: C) => {
				const session = state.seats.find((seat) => seat.session !== "")?.session as SessionId | undefined;
				const plan = await store.plan({ table, version }, ctx);
				if (session === undefined || plan === "")
					throw invalid("args", "plan-table: there is no such version to save");
				const location = await runtime.value.host.root(
					(root) => locationOf(session, root),
					withAbortSignal(AbortSignal.timeout(REACH_MS), ctx),
				);
				const versions: string[] = [];
				for (let each = 1; each <= state.versions; each++)
					versions.push(await store.plan({ table, version: each }, ctx));
				const at = { workspace, caller, location };
				const saved: Saved = await savePlan(things, keep.value, at, { path, plan, versions, overwrite }, ctx);
				if (saved.kind === "saved") await apply({ kind: "saved", path: saved.path, version }, ctx);
				return saved;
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
				save: async ({ version, path, overwrite }, ctx) => {
					const state = stateOf(await store.read({ table }, ctx));
					const saved = await saveAs(state, version, path, overwrite, ctx);
					if (saved.kind === "saved") await apply({ kind: "saveTo", path }, ctx);
					return saved;
				},
				saveTo: async ({ path }, ctx) => {
					await apply({ kind: "saveTo", path: path.trim() }, ctx);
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
				moreWithNote: async ({ rounds, text }, ctx) => {
					await apply({ kind: "more", rounds, text }, ctx);
					return null;
				},
				accept: async ({ version }, ctx) => {
					const accepted = await halt({ kind: "accept", version }, ctx);
					const { startedBy, saveTo } = accepted;
					let where = "";
					if (saveTo.path !== "") {
						// Accepted it is either way: a save that fails is said on the page.
						try {
							const saved = await saveAs(accepted, version, saveTo.path, false, ctx);
							if (saved.kind === "saved") where = ` It is saved in ${saved.path}.`;
							else await apply({ kind: "saveFailed", error: "exists" }, ctx);
						} catch (error) {
							const why = error instanceof Error ? error.message : String(error);
							await apply({ kind: "saveFailed", error: why.replace(/^plan-table: /, "").slice(0, 500) }, ctx);
						}
					}
					if (startedBy !== "")
						await control(startedBy, ctx, async (session, root) =>
							(await root.get(SessionControl, { session })).send(
								{
									text:
										`The user accepted version ${version} of the plan at the plan table ${table}. ` +
										`Read it with w1__plan_table__table__read.${where}`,
									author: { ...PLUGIN, name: "Plan Table" },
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
