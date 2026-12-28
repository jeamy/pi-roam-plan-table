// The table drawn: its agents round it in the order of their turns, the newest version in the middle, and below it a
// field per turn, a row per round.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { messages } from "./messages.ts";
import { seatOf, type TableState } from "./rules.ts";
import styles from "./table-picture.module.css";

const WIDTH = 640;
const HEIGHT = 330;
const MIDDLE = { x: WIDTH / 2, y: HEIGHT / 2 };
/** The line the seats are on. */
const RING = { x: 220, y: 108 };
const SEAT = 25;
/** What an arrow keeps free of the seats' middles. */
const GAP = SEAT + 9;

const angleOf = (seat: number, seats: number) => (seat / seats) * 2 * Math.PI - Math.PI / 2;
const at = (angle: number) => ({
	x: MIDDLE.x + RING.x * Math.cos(angle),
	y: MIDDLE.y + RING.y * Math.sin(angle),
});
/** `GAP` as an angle, at a place on the ring. */
const gapAt = (angle: number) => GAP / Math.hypot(RING.x * Math.sin(angle), RING.y * Math.cos(angle));

function arrow(from: number, seats: number): string {
	const start = angleOf(from, seats);
	const end = angleOf(from + 1, seats);
	const a = at(start + gapAt(start));
	const b = at(end - gapAt(end));
	return `M ${a.x} ${a.y} A ${RING.x} ${RING.y} 0 0 1 ${b.x} ${b.y}`;
}

const short = (text: string) => (text.length > 24 ? `${text.slice(0, 23)}…` : text);

type Props = { state: TableState; onPick: (version: number) => void };

export function TablePicture({ state, onPick }: Props) {
	return (
		<div className={styles.picture}>
			<Round state={state} />
			<Timeline onPick={onPick} state={state} />
		</div>
	);
}

function Round({ state }: { state: TableState }) {
	const { t } = useMessages(messages);
	const id = useId();
	const seats = state.seats.length;
	const has = state.phase === "running" || state.phase === "paused" || state.phase === "failed" ? seatOf(state) : -1;
	const version = state.accepted > 0 ? state.accepted : state.versions;
	const tip = (name: string, className: string | undefined) => (
		<marker id={`${id}${name}`} markerHeight="7" markerWidth="7" orient="auto" refX="6" refY="4" viewBox="0 0 8 8">
			<path className={className} d="M 0 0 L 8 4 L 0 8 z" />
		</marker>
	);
	return (
		<svg
			aria-label={t("picture")}
			className={styles.round}
			data-has-turn={has + 1}
			data-phase={state.phase}
			role="img"
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
		>
			<defs>
				{tip("next", styles.tip)}
				{tip("now", styles.tipNow)}
			</defs>
			<ellipse className={styles.top} cx={MIDDLE.x} cy={MIDDLE.y} rx={140} ry={58} />
			<text className={styles.version} textAnchor="middle" x={MIDDLE.x} y={MIDDLE.y + (state.accepted > 0 ? 0 : 7)}>
				{version === 0 ? "…" : t("versionOf", version)}
			</text>
			{state.accepted > 0 && (
				<text className={styles.done} textAnchor="middle" x={MIDDLE.x} y={MIDDLE.y + 24}>
					✓ {t("acceptedShort")}
				</text>
			)}
			{state.seats.map((seat, index) => {
				const angle = angleOf(index, seats);
				const { x, y } = at(angle);
				// The arrow the plan came along to who has the turn now.
				const now = state.turn > 0 && has >= 0 && (index + 1) % seats === has;
				const above = Math.sin(angle) < -0.01;
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: a seat is its place in the order.
					<g key={index}>
						<path
							className={now ? styles.arrowNow : styles.arrow}
							d={arrow(index, seats)}
							markerEnd={`url(#${id}${now ? "now" : "next"})`}
						/>
						{index === has && state.phase === "running" && (
							<circle className={styles.pulse} cx={x} cy={y} r={SEAT} />
						)}
						<circle className={index === has ? styles[state.phase] : styles.seat} cx={x} cy={y} r={SEAT} />
						<text
							className={index === has ? styles.numberNow : styles.number}
							textAnchor="middle"
							x={x}
							y={y + 6}
						>
							{index + 1}
						</text>
						<text className={styles.model} textAnchor="middle" x={x} y={above ? y - SEAT - 9 : y + SEAT + 18}>
							{short(seat.model.model)}
						</text>
					</g>
				);
			})}
		</svg>
	);
}

function Timeline({ state, onPick }: Props) {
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
