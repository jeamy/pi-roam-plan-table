// The table on the page: its start form, then where it stands, the plan and the turns that led to it.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	ForumIcon,
	thingPage,
	useAction,
	useLinks,
	useMessages,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { Transcript } from "@earendil-works/pi-roam/v1/web/transcript";
import { useId, useMemo, useState } from "react";
import { NOTE_MAX, ROUNDS_MAX, SeatsPlace, TableKind, TableView } from "./contract.ts";
import { LookPicker, useBoardLook } from "./look.tsx";
import { messages } from "./messages.ts";
import { Plan } from "./plan-view.tsx";
import { costOf, roundOf, seatOf, stateOf, type TableState, type Turn } from "./rules.ts";
import { Setup } from "./setup.tsx";
import styles from "./table.module.css";
import { TablePicture } from "./table-picture.tsx";
import { type Held, numbers, type TableProps, type Write } from "./view-types.ts";

export default defineFacet((_host, self) => {
	thingPage(self, TableKind, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		views: [{ id: TableView, title: messages.message("view"), area: "main", component: Screen, read: ["data"] }],
	});
	workspacePage(self, SeatsPlace, { title: messages.message("seatsKind"), icon: ForumIcon, views: [] });
	self.contribute(Translations, messages.translations);
});

function Screen({ held, thing, workspace }: TableProps) {
	const [look, setLook] = useBoardLook();
	const state = useMemo(() => stateOf(held.data.data), [held.data.data]);
	const { t } = useMessages(messages);
	return (
		<div className={styles.table} data-board-look={look} data-plan-table={state.phase}>
			<div className={styles.lookBar}>
				<LookPicker look={look} onChange={setLook} />
			</div>
			{state.phase !== "setup" ? (
				<Work held={held} state={state} table={thing} workspace={workspace} />
			) : held.can.write === undefined ? (
				<p>{t("notStarted")}</p>
			) : (
				<Setup held={held} workspace={workspace} write={held.can.write} />
			)}
		</div>
	);
}

type WorkProps = { held: Held; state: TableState; workspace: WorkspaceId };

function Work({ held, state, table, workspace }: WorkProps & { table: string }) {
	const { t } = useMessages(messages);
	const [picked, setPicked] = useState<number>();
	const version = picked ?? (state.accepted > 0 ? state.accepted : state.versions);
	return (
		<>
			<Head held={held} state={state} version={version} />
			{held.can.write !== undefined && (state.phase === "failed" || state.phase === "paused") && (
				<Reseat held={held} key={state.turn} state={state} workspace={workspace} write={held.can.write} />
			)}
			<TablePicture onPick={setPicked} selectedVersion={version} state={state} />
			<div className={styles.columns}>
				<section className={styles.panel}>
					<h2 className={styles.heading}>{t("planPanel")}</h2>
					{version === 0 ? (
						<p className={styles.quiet}>{t("noPlan")}</p>
					) : (
						<Plan
							held={held}
							// The newest one is followed as it changes, another one stays.
							onPick={(next) => setPicked(next === state.versions ? undefined : next)}
							state={state}
							table={table}
							version={version}
						/>
					)}
				</section>
				<Turns held={held} onPick={setPicked} state={state} />
			</div>
		</>
	);
}

/** Another model for the agent whose turn failed or was paused; it takes the turn at once. */
function Reseat({ held, state, workspace, write }: WorkProps & { write: Write }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const offered = useSessionModels(workspace, "new");
	const now = state.seats[seatOf(state)]?.model ?? null;
	const [picked, setPicked] = useState<ModelChoice>();
	return (
		<div className={styles.reseat}>
			<div className={styles.row}>
				<span className={styles.label}>{t("otherModel", seatOf(state) + 1)}</span>
				<ModelPicker
					models={offered.kind === "ready" ? offered.rows : undefined}
					onChange={setPicked}
					value={picked ?? now}
				/>
				<Button
					disabled={picked === undefined}
					hierarchy="secondary"
					onClick={() => picked !== undefined && action.run((ctx) => write.reseat({ model: picked }, ctx))}
					pending={action.pending}
				>
					{t("reseat")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** What the agent whose turn it is does right now: its session's transcript, as it grows. */
function Live({ state }: { state: TableState }) {
	const { t } = useMessages(messages);
	const seat = seatOf(state);
	const session = state.seats[seat]?.session ?? "";
	if (state.phase !== "running") return null;
	if (session === "") return <p className={styles.quiet}>{t("seating", seat + 1)}</p>;
	return (
		<details className={styles.live} open>
			<summary>{t("live", seat + 1)}</summary>
			<LiveTranscript key={session} session={session as SessionId} />
		</details>
	);
}

function LiveTranscript({ session }: { session: SessionId }) {
	const main = useMainConversation(session);
	return (
		<div className={styles.transcript} data-live={session}>
			<Transcript conversation={main.kind === "ready" ? main.main : undefined} session={session} />
		</div>
	);
}

/** Where the table stands, and what can be done about it. */
function Head({ held, state, version }: { held: Held; state: TableState; version: number }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [rounds, setRounds] = useState(1);
	const { write, decide } = held.can;
	const { phase } = state;
	const agent = seatOf(state) + 1;
	const status = {
		setup: "",
		running: t("running", agent, roundOf(state), state.rounds),
		paused: t("paused", agent),
		failed: t("failed", agent),
		waiting: t("waiting"),
		accepted: t("accepted", state.accepted),
	}[phase];
	const time = new Date(state.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	const stopped = phase === "paused" || phase === "failed";
	return (
		<header className={`${styles.head} ${styles.panel}`} data-phase={phase}>
			<span className={styles.eyebrow}>{t("kindTitle")}</span>
			<output>
				<span className={styles.status}>{status}</span>{" "}
				{phase === "running" && <span className={styles.quiet}>{t("since", time)}</span>}
				{costOf(state) > 0 && (
					<span className={styles.cost} data-cost title={t("costHint")}>
						{t("spent", costOf(state))}
					</span>
				)}
			</output>
			{phase === "failed" && <div className={styles.problem}>{state.error}</div>}
			<details className={styles.briefPreview}>
				<summary>{t("briefPanel")}</summary>
				<p>{state.brief}</p>
			</details>
			<div className={styles.row}>
				{decide !== undefined && version > 0 && state.accepted !== version && (
					<Button
						hierarchy="primary"
						onClick={() => action.run((ctx) => decide.accept({ version }, ctx))}
						pending={action.pending}
					>
						{t("accept", version)}
					</Button>
				)}
				{write !== undefined && phase === "running" && (
					<Button hierarchy="secondary" onClick={() => action.run((ctx) => write.pause(ctx))}>
						{t("pause")}
					</Button>
				)}
				{write !== undefined && stopped && (
					<>
						<Button hierarchy="secondary" onClick={() => action.run((ctx) => write.resume(ctx))}>
							{phase === "failed" ? t("retry") : t("resume")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => action.run((ctx) => write.skip(ctx))}>
							{t("skip")}
						</Button>
					</>
				)}
				{write !== undefined && (phase === "waiting" || phase === "accepted") && (
					<>
						<Button hierarchy="secondary" onClick={() => action.run((ctx) => write.more({ rounds }, ctx))}>
							{t("more")}
						</Button>
						<select
							aria-label={t("rounds")}
							onChange={(event) => setRounds(Number(event.currentTarget.value))}
							value={rounds}
						>
							{numbers(1, ROUNDS_MAX).map((n) => (
								<option key={n} value={n}>
									{t("moreRounds", n)}
								</option>
							))}
						</select>
					</>
				)}
			</div>
			{state.saveError !== "" ? (
				<div className={styles.problem} role="alert">
					{t("notSaved", state.saveTo.path)} {state.saveError === "exists" ? t("isThere") : state.saveError}
				</div>
			) : (
				state.saveTo.path !== "" &&
				phase !== "accepted" && (
					<div className={styles.row}>
						<span className={styles.quiet} data-save-to>
							{t("willSave", state.saveTo.path)}
						</span>
						{write !== undefined && (
							<Button
								density="compact"
								hierarchy="tertiary"
								onClick={() => action.run((ctx) => write.saveTo({ path: "" }, ctx))}
							>
								{t("forgetSave")}
							</Button>
						)}
					</div>
				)
			)}
			{state.saved !== null && (
				<div className={styles.quiet} data-saved={state.saved.version}>
					✓ {t("savedAt", state.saved.version, state.saved.path)}
				</div>
			)}
			<ErrorLine text={action.error} />
		</header>
	);
}

/** The turns, newest first, with what the person said between them. */
function Turns({ held, state, onPick }: { held: Held; state: TableState; onPick: (version: number) => void }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const what = (turn: Turn) =>
		turn.outcome === "wrote" ? t("wrote", turn.version) : t(turn.outcome === "skipped" ? "skipped" : "unchanged");
	const notesAt = (turn: number) => state.notes.filter((note) => note.turn === turn);
	const open = (seat: number, then?: string) => {
		const session = then ?? state.seats[seat]?.session ?? "";
		if (session === "") return null;
		return (
			<Button
				density="compact"
				hierarchy="tertiary"
				onClick={() => links.open({ kind: "workspace", workspace: session as WorkspaceId })}
			>
				{t("open")}
			</Button>
		);
	};
	const editsAt = (turn: number) =>
		state.edits
			.filter((edit) => edit.turn === turn)
			.toReversed()
			.map(({ version }) => (
				<div className={`${styles.turn} ${styles.said}`} data-edit={version} key={`edit:${version}`}>
					<span className={styles.label}>{t("edited", version)}</span>{" "}
					<Button density="compact" hierarchy="tertiary" onClick={() => onPick(version)}>
						{t("versionOf", version)}
					</Button>
				</div>
			));
	const notes = (turn: number) => [...editsAt(turn), ...notesOf(turn)];
	const notesOf = (turn: number) =>
		notesAt(turn).map((note, at) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: notes are only ever added.
			<div className={`${styles.turn} ${styles.said}`} key={`${turn}:${at}`}>
				<div className={styles.label}>{t("noted")}</div>
				{note.quote !== undefined && <blockquote className={styles.quote}>{note.quote}</blockquote>}
				{note.text}
			</div>
		));
	const working = state.phase === "running" || state.phase === "paused" || state.phase === "failed";
	return (
		<section className={`${styles.side} ${styles.panel}`}>
			<h2 className={styles.heading}>{t("activityPanel")}</h2>
			<Live state={state} />
			{held.can.write !== undefined && <Say held={held} write={held.can.write} />}
			<div className={styles.label}>{t("turns")}</div>
			{notes(state.turn)}
			{working && (
				<div className={styles.turn}>
					<div className={styles.row}>
						<span>
							<b>{t("agent", seatOf(state) + 1)}</b> · {t("round", roundOf(state))}
							{state.phase === "running" && " …"}
						</span>
						{open(seatOf(state))}
					</div>
					<div className={styles.quiet}>{state.seats[seatOf(state)]?.model.model}</div>
				</div>
			)}
			{state.turns.toReversed().map((turn) => (
				<div className={styles.side} key={turn.turn}>
					<div className={`${styles.turn} ${turn.outcome === "wrote" ? styles.wrote : ""}`} data-turn={turn.turn}>
						<div className={styles.row}>
							<span>
								<b>{t("agent", turn.seat + 1)}</b> · {t("round", turn.round)} · {what(turn)}
							</span>
							{turn.outcome === "wrote" && (
								<Button density="compact" hierarchy="tertiary" onClick={() => onPick(turn.version)}>
									{t("versionOf", turn.version)}
								</Button>
							)}
							{open(turn.seat, turn.session)}
						</div>
						<div className={styles.quiet}>
							{turn.model ?? state.seats[turn.seat]?.model.model}
							{turn.cost !== undefined && turn.cost > 0 && ` · ${t("dollars", turn.cost)}`}
						</div>
						{turn.summary !== "" && <Markdown text={turn.summary} />}
						{turn.findings !== "" && (
							<details>
								<summary>{t("findings")}</summary>
								<Markdown text={turn.findings} />
							</details>
						)}
					</div>
					{notes(turn.turn)}
				</div>
			))}
		</section>
	);
}

function Say({ held, write }: { held: Held; write: Write }) {
	const { t } = useMessages(messages);
	const id = useId();
	const action = useAction(held);
	const [text, setText] = useState("");
	const send = async () => {
		const result = await action.run((ctx) => write.note({ text: text.trim() }, ctx));
		if (result.kind === "done") setText("");
	};
	return (
		<div className={styles.field}>
			<label className={styles.label} htmlFor={id}>
				{t("note")}
			</label>
			<textarea
				id={id}
				maxLength={NOTE_MAX}
				onChange={(event) => setText(event.currentTarget.value)}
				rows={3}
				value={text}
			/>
			<div className={styles.row}>
				<Button disabled={text.trim() === ""} hierarchy="secondary" onClick={send} pending={action.pending}>
					{t("send")}
				</Button>
				<span className={styles.quiet}>{t("noteHint")}</span>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
