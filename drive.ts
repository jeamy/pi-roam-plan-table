// Gives the turns: for each running table a loop that sends the agent whose turn it is its message, waits for the
// answer and passes the plan on. What it needs to go on is in the store, so a restarted server picks the turn up again;
// a message sent twice under one id reaches the agent once.
import {
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	type Source,
	sessionOf,
	sleep,
	ThingsList,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionSpend, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SeatsPlace, type TableId } from "./contract.ts";
import { diffLines } from "./diff.ts";
import { Homes } from "./homes.ts";
import { planTablePlugin } from "./plugin.ts";
import {
	type Event,
	editsFor,
	nudgeOf,
	plainError,
	promptOf,
	readAnswer,
	seatOf,
	stateOf,
	type TableState,
} from "./rules.ts";
import { PlanStore } from "./store.ts";

/** How often a waiting turn looks for its answer. */
const LOOK_MS = 2_000;
/** Looks at an idle agent without an answer, or that fail, before the turn counts as failed. */
const PATIENCE = 8;
/** How long one look or message may take: a session whose worker can't start would keep it waiting for good. */
const REACH_MS = 60_000;
/** How long a look waits for what the session spent. */
const SPEND_MS = 5_000;

const AUTHOR = { kind: "plugin", plugin: planTablePlugin.name, name: "Plan Table" } as const;
const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 1_000);

export function serveDrive(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, planTablePlugin.id("drive"), (self) => {
		const store = self.get(PlanStore, {});
		const homes = self.get(Homes, {});
		const runtime = self.registry(ServerRuntime);
		const running = self.liveQuery(store.states.running, {}, { first: 500 });
		self.onLive(async (ctx) => {
			const asServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				runtime.value.host.root(fn, withAbortSignal(AbortSignal.timeout(REACH_MS), ctx));
			const read = async (table: TableId) => stateOf(await store.read({ table }, ctx));
			const apply = (table: TableId, event: Event) => store.apply({ table, event: JSON.stringify(event) }, ctx);

			/** The session of the seat whose turn it is, made where there is none or it was put away. */
			const seated = async (table: TableId, state: TableState): Promise<SessionId> => {
				const at = seatOf(state);
				const seat = state.seats[at];
				if (seat === undefined) throw new Error("no seat has the turn");
				if (seat.session !== "" && (await isThere(asServer, seat.session as WorkspaceId)))
					return seat.session as SessionId;
				const { workspace, by } = await homes.of({ table }, ctx);
				if (workspace === "") throw new Error("the table's place is not known");
				const source = JSON.parse(by) as Source;
				return asServer(async (root) => {
					const things = await root.get(Things, {});
					const home = await homeOf(workspace as WorkspaceId, root);
					let place = state.place as WorkspaceId;
					if (state.place === "" || !(await isThere(asServer, place))) {
						const name = (await things.nameOf({ thing: table }, root)) ?? "Plan";
						const input = { private: home.private };
						const made = await makeWorkspace(
							things,
							SeatsPlace,
							{ workspace: home.parent, name: `Plan Table: ${name}`.slice(0, 200), input, by: source },
							root,
						);
						place = made.workspace;
						await apply(table, { kind: "place", place });
					}
					const made = await makeWorkspace(
						things,
						SessionWorkspace,
						{
							workspace: place,
							name: `Agent ${at + 1} · ${seat.model.model}`.slice(0, 200),
							input: {
								model: seat.model,
								shared: true,
								...(home.location === undefined
									? {}
									: { location: { kind: "folder", location: home.location } as const }),
							},
							by: source,
						},
						root,
					);
					await apply(table, { kind: "seated", seat: at, session: made.workspace });
					return sessionOf(made.workspace);
				});
			};

			/** One turn, from its message to its outcome; ends also when the turn is no longer this one. */
			const giveTurn = async (table: TableId, state: TableState): Promise<void> => {
				const { turn, attempt } = state;
				const fail = (error: string) => apply(table, { kind: "failed", turn, attempt, error });
				const id = `${table}:${turn}:${attempt}`;
				const plan = state.versions === 0 ? "" : await store.plan({ table, version: state.versions }, ctx);
				const hasPlan = plan !== "";
				let session: SessionId;
				try {
					session = await seated(table, state);
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) throw error;
					await fail(wordsOf(error));
					return;
				}
				const say = (text: string, requestId: string) =>
					asServer(async (root) =>
						(await root.get(SessionControl, { session })).send({ text, author: AUTHOR, requestId }, root),
					);
				const changes = await changesFor(state, (version) => store.plan({ table, version }, ctx));
				/** Keeps what the session spent; not knowing it never costs a turn. */
				let known = state.spent[session] ?? 0;
				const count = async () => {
					const total = await spentBy(asServer, session).catch(() => undefined);
					if (total === undefined || total === known) return;
					known = total;
					await apply(table, { kind: "spent", session, total });
				};
				let sent = false;
				let nudged = false;
				let empty = 0;
				let failures = 0;
				for (;;) {
					const now = await read(table);
					if (now.phase !== "running" || now.turn !== turn || now.attempt !== attempt) return;
					try {
						if (!sent) {
							await say(promptOf(state, plan, changes), id);
							sent = true;
						}
						const { state: work, answers } = await asServer(async (root) =>
							(await root.get(SessionControl, { session })).answer({ entries: 20 }, root),
						);
						failures = 0;
						if (sent) await count();
						if (work === "idle") {
							const mine = answers.filter((answer) => answer.at >= state.startedAt);
							const answer = mine
								.toReversed()
								.map(({ text }) => readAnswer(text, hasPlan))
								.find((each) => each !== undefined);
							if (answer !== undefined) {
								const same = answer.plan === plan;
								await apply(table, { kind: "answered", turn, attempt, answer, same });
								return;
							}
							if (mine.length > 0 && !nudged) {
								await say(nudgeOf(hasPlan), `${id}:form`);
								nudged = true;
								empty = 0;
							} else {
								empty += 1;
								if (empty >= PATIENCE) {
									await fail(
										mine.length > 0
											? "The agent's answer holds no plan in the form asked for."
											: ((await whyOf(asServer, session)) ?? "The agent stopped without an answer."),
									);
									return;
								}
							}
						} else empty = 0;
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) throw error;
						failures += 1;
						if (failures >= PATIENCE) {
							await fail(wordsOf(error));
							return;
						}
					}
					await sleep(LOOK_MS, ctx);
				}
			};

			const driven = new Set<TableId>();
			const drive = async (table: TableId) => {
				try {
					for (;;) {
						const state = await read(table);
						if (state.phase !== "running" || ctx.abortSignal?.aborted === true) return;
						await giveTurn(table, state);
					}
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) return;
					reportError(`plan-table: table ${table} stopped`, error, ctx);
					await sleep(LOOK_MS * 5, ctx);
				} finally {
					driven.delete(table);
					// Started again while this loop was ending.
					if (ctx.abortSignal?.aborted !== true) look();
				}
			};
			const look = () => {
				for (const { table } of running.value.rows) {
					if (driven.has(table)) continue;
					driven.add(table);
					void drive(table);
				}
			};
			const watch = await running.watch(ctx);
			try {
				watch.start(async () => look());
				look();
				await untilAborted(ctx);
			} finally {
				await watch.stop();
			}
		});
	});
}

/** What the person changed since the last turn of the agent whose turn it is, as lines with their sign. */
async function changesFor(state: TableState, planOf: (version: number) => Promise<string>): Promise<string> {
	const parts: string[] = [];
	for (const { version } of editsFor(state)) {
		const lines = diffLines(await planOf(version - 1), await planOf(version));
		const changed = lines?.filter(({ kind }) => kind !== "same") ?? [];
		const shown = changed.map(({ kind, text }) => `${kind === "added" ? "+" : "-"} ${text}`);
		parts.push(`Version ${version}:`, ...(lines === undefined ? ["(rewritten as a whole)"] : shown));
	}
	return parts.join("\n");
}

/** The dollars session `session` spent, its subagents' too; `undefined` until its worker knows. */
export const spentBy = (asServer: AsServer, session: SessionId): Promise<number | undefined> =>
	asServer(async (root) => {
		const spending = withTicks(await root.get(SessionSpend, { session }), "read");
		if (spending === undefined) return undefined;
		// A worker just started knows it a moment later.
		const bounded = withAbortSignal(AbortSignal.timeout(SPEND_MS), root as Context);
		const spend = await until(spending.spend, (value) => value !== null, bounded);
		return spend?.conversations.reduce((sum, { costs }) => sum + costs.total, 0);
	});

type AsServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>) => Promise<T>;

/** Whether workspace `workspace` is there and not archived. */
const isThere = (asServer: AsServer, workspace: WorkspaceId): Promise<boolean> =>
	asServer(async (root) => {
		const [row] = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
		return row !== undefined && !row.archived;
	});

/** What a session's last run failed of, in the provider's words where it gave some; `undefined`: it didn't fail. */
const whyOf = (asServer: AsServer, session: SessionId): Promise<string | undefined> =>
	asServer(async (root) => {
		const agent = await agentOf(session, root);
		if (agent === undefined) return undefined;
		const { rows } = await until(agent.conversations, () => true, root as Context);
		const run = rows.find(({ conversation }) => conversation === agent.main.value)?.run ?? rows[0]?.run;
		return run?.kind === "failed" ? plainError(run.detail ?? run.reason) : undefined;
	});

/**
 * Where the seats go for a table in `workspace`: into that place; for a table in a session beside the session, working
 * where the session works. A table only some may see gets seats only they may see.
 */
async function homeOf(workspace: WorkspaceId, root: Ctx<PiRoamPrincipal>) {
	const place = await root.get(Workspace, { workspace });
	const info = await until(place.info, () => true, root);
	const isPrivate = info.present && info.private;
	if (info.kind !== SessionWorkspace.name || info.parent === null)
		return { parent: workspace, private: isPrivate, location: undefined };
	return { parent: info.parent, private: isPrivate, location: await locationOf(workspace, root) };
}

/** Where session `session` works now. */
export async function locationOf(session: WorkspaceId, root: Ctx<PiRoamPrincipal>) {
	const agent = await agentOf(session, root);
	return agent === undefined ? undefined : ((await until(agent.location, () => true, root as Context)) ?? undefined);
}

/** Session `session`'s agent thing. */
async function agentOf(session: WorkspaceId, root: Ctx<PiRoamPrincipal>) {
	const things = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const { rows } = await until(things.list, (list) => list.rows.length > 0, root as Context);
	const thing = rows[0] === undefined ? undefined : idOf(AgentKind, rows[0]);
	return thing === undefined ? undefined : root.get(AgentKind.contract, { workspace: session, thing });
}
