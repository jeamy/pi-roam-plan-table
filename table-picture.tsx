// The live board: agent cards in the fixed turn order, and a version matrix below them.
import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { AgentCard } from "./agent-card.tsx";
import { messages } from "./messages.ts";
import { seatOf, type TableState } from "./rules.ts";
import common from "./table.module.css";
import styles from "./table-picture.module.css";

type Props = { state: TableState; onPick: (version: number) => void; selectedVersion?: number };

export function TablePicture({ state, onPick, selectedVersion }: Props) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const live = state.phase === "running" || state.phase === "paused" || state.phase === "failed";
	const turn = seatOf(state);
	const version = state.accepted || state.versions;
	return (
		<section aria-label={t("picture")} className={`${common.panel} ${common.crew} ${styles.picture}`}>
			<header className={common.panelHead}>
				<h2 className={common.heading}>{t("agents")}</h2>
				{version > 0 && (
					<span className={common.chip}>
						{t("versionOf", version)}
						{state.accepted > 0 && ` · ${t("acceptedShort")}`}
					</span>
				)}
			</header>
			<ol className={common.agentGrid}>
				{state.seats.map(({ session, model }, index) => {
					const phase = !live || index !== turn ? null : state.phase;
					const tone =
						phase === "running"
							? "active"
							: phase === "paused"
								? "paused"
								: phase === "failed"
									? "failed"
									: live && index < turn
										? "done"
										: "idle";
					const caption = !live
						? "stoppedSeat"
						: tone === "done"
							? "doneSeat"
							: tone === "active"
								? "active"
								: tone === "paused"
									? "pausedSeat"
									: tone === "failed"
										? "failedSeat"
										: "queued";
					return (
						<AgentCard
							caption={t(caption)}
							// biome-ignore lint/suspicious/noArrayIndexKey: the card is the ordered seat.
							key={index}
							name={t("agent", index + 1)}
							number={index + 1}
							tone={tone}
						>
							<div className={styles.model} title={model.model}>
								{model.model}
							</div>
							{session !== "" && (
								<Button
									density="compact"
									hierarchy="tertiary"
									onClick={() => links.open({ kind: "workspace", workspace: session as WorkspaceId })}
								>
									{t("open")}
								</Button>
							)}
						</AgentCard>
					);
				})}
			</ol>
			<Timeline onPick={onPick} selectedVersion={selectedVersion} state={state} />
		</section>
	);
}

function Timeline({ state, onPick, selectedVersion }: Props) {
	const { t } = useMessages(messages);
	const seats = state.seats.length;
	const rounds = Array.from({ length: state.rounds }, (_, round) => round);
	const working = state.phase === "running" || state.phase === "paused" || state.phase === "failed";
	const field = (turn: number) => {
		const done = state.turns[turn];
		const seat = t("agent", (turn % seats) + 1);
		if (done?.outcome === "wrote")
			return (
				<button
					aria-label={t("versionOf", done.version)}
					aria-pressed={done.version === selectedVersion}
					className={done.version === state.accepted ? styles.fieldAccepted : styles.fieldWrote}
					onClick={() => onPick(done.version)}
					title={`${seat}: ${done.summary}`}
					type="button"
				>
					V{done.version}
				</button>
			);
		if (done !== undefined) {
			const what = t(done.outcome === "skipped" ? "skipped" : "unchanged");
			return (
				<span className={styles.field} title={`${seat}: ${what}`}>
					{done.outcome === "skipped" ? "✕" : "="}
				</span>
			);
		}
		if (working && turn === state.turn)
			return <span className={`${styles.field} ${styles.fieldNow}`}>{state.phase === "running" ? "…" : "!"}</span>;
		return <span className={`${styles.field} ${styles.fieldOpen}`} />;
	};
	return (
		<div className={styles.timeline}>
			<table>
				<thead>
					<tr>
						<td />
						{state.seats.map((_, seat) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a seat is its place in the order.
							<th key={seat} scope="col">
								{t("agent", seat + 1)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rounds.map((round) => (
						<tr key={round}>
							<th scope="row">{t("round", round + 1)}</th>
							{state.seats.map((_, seat) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a seat is its place in the order.
								<td key={seat}>{field(round * seats + seat)}</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
			<div className={styles.legend}>{t("legend")}</div>
		</div>
	);
}
