// The table before its start: what to plan, and which models sit at it.
import { Button } from "@earendil-works/elanor-react";
import { arr, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ErrorLine, plugin, useAction, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useId, useState } from "react";
import { AgentCard } from "./agent-card.tsx";
import { BRIEF_MAX, ROUNDS_DEFAULT, ROUNDS_MAX, Rounds, SEATS_DEFAULT, SEATS_MAX, SEATS_MIN } from "./contract.ts";
import { messages } from "./messages.ts";
import { planTablePlugin } from "./plugin.ts";
import styles from "./table.module.css";
import { type Held, numbers, type Write } from "./view-types.ts";

const RECENT_MAX = 4;

/** The models of the tables a person started last, newest first: the next one starts with the first. */
const RecentModels = plugin(planTablePlugin.name).pageSlot<ModelChoice[][]>("recent-models", {
	initial: [],
	stored: { version: 1, schema: arr(arr(ModelChoice)) },
});

/** The rounds a person chose last. */
const LastRounds = plugin(planTablePlugin.name).pageSlot<number>("last-rounds", {
	initial: ROUNDS_DEFAULT,
	stored: { version: 1, schema: Rounds },
});

const keyOf = ({ provider, model, thinking }: ModelChoice) => `${provider}/${model}/${thinking}`;
const sameModel = (a: ModelChoice, b: ModelChoice | undefined) => b !== undefined && keyOf(a) === keyOf(b);
const sameSet = (a: readonly ModelChoice[], b: readonly ModelChoice[]) =>
	a.length === b.length && a.every((model, at) => sameModel(model, b[at]));
const isOffered = (rows: readonly ProviderRows[] | undefined, { provider, model }: ModelChoice) =>
	rows === undefined ||
	rows.some((row) => row.provider === provider && row.models.some((offered) => offered.model === model));

/** The start form: the brief, who sits at the table, and for how long. */
export function Setup({ held, workspace, write }: { held: Held; workspace: WorkspaceId; write: Write }) {
	const { t } = useMessages(messages);
	const id = useId();
	const action = useAction(held);
	const offered = useSessionModels(workspace, "new");
	const nearest = useNearestDefaults(workspace);
	const [recent, setRecent] = usePageSlot(RecentModels);
	const last = recent[0] ?? [];
	const [brief, setBrief] = useState("");
	const [rounds, setRounds] = usePageSlot(LastRounds);
	const [count, setCount] = useState<number>();
	const [picked, setPicked] = useState<ReadonlyMap<number, ModelChoice | null>>(new Map());
	const preset = nearest.kind === "ready" ? (nearest.defaults?.model ?? null) : null;
	const seats = count ?? (last.length >= SEATS_MIN ? last.length : SEATS_DEFAULT);
	const models = numbers(0, seats - 1).map((at) =>
		picked.get(at) === undefined ? (last[at] ?? preset) : (picked.get(at) ?? null),
	);
	const chosen = models.filter((model) => model !== null);
	const rows = offered.kind === "ready" ? offered.rows : undefined;
	const gone = models.filter((model) => model !== null && !isOffered(rows, model));
	const ready = brief.trim() !== "" && chosen.length === seats && rows !== undefined && gone.length === 0;
	const one = chosen.length === seats && chosen.every((model) => sameModel(model, chosen[0])) ? chosen[0] : undefined;
	const seat = (set: readonly ModelChoice[]) => {
		setPicked(new Map(set.map((model, at) => [at, model] as const)));
		setCount(set.length);
	};
	const remove = (seatAt: number) => {
		const left = models.filter((_, at) => at !== seatAt);
		setPicked(new Map(left.map((model, at) => [at, model] as const)));
		setCount(seats - 1);
	};
	const move = (at: number, by: -1 | 1) => {
		const to = at + by;
		if (to < 0 || to >= seats) return;
		const next = [...models];
		[next[to], next[at]] = [next[at] ?? null, next[to] ?? null];
		setPicked(new Map(next.map((model, index) => [index, model] as const)));
	};
	/** A new seat uses the last visible model, also when the previous seat was empty. */
	const add = () => {
		if (seats >= SEATS_MAX) return;
		setPicked((now) => new Map(now).set(seats, models.at(-1) ?? null));
		setCount(seats + 1);
	};
	const start = async () => {
		const result = await action.run((ctx) => write.start({ brief: brief.trim(), models: chosen, rounds }, ctx));
		if (result.kind === "done")
			setRecent([chosen, ...recent.filter((set) => !sameSet(set, chosen))].slice(0, RECENT_MAX));
	};
	return (
		<form
			className={styles.setup}
			onSubmit={(event) => {
				event.preventDefault();
				if (ready && !action.pending) void start();
			}}
		>
			<header className={styles.hero}>
				<span className={styles.eyebrow}>{t("kindTitle")}</span>
				<h1>{t("setupLabel")}</h1>
				<p>{t("intro")}</p>
			</header>
			<div className={styles.setupLayout}>
				<section className={`${styles.panel} ${styles.field}`}>
					<label className={styles.heading} htmlFor={`${id}brief`}>
						{t("brief")}
					</label>
					<textarea
						aria-describedby={`${id}brief-hint`}
						id={`${id}brief`}
						maxLength={BRIEF_MAX}
						onChange={(event) => setBrief(event.currentTarget.value)}
						placeholder={t("briefPlaceholder")}
						rows={6}
						value={brief}
					/>
					<div className={styles.quiet} id={`${id}brief-hint`}>
						{t("briefHint")}
					</div>
				</section>
				<section className={`${styles.panel} ${styles.roundSettings}`}>
					<label className={styles.heading} htmlFor={`${id}rounds`}>
						{t("rounds")}
					</label>
					<select
						id={`${id}rounds`}
						onChange={(event) => setRounds(Number(event.currentTarget.value))}
						value={rounds}
					>
						{numbers(1, ROUNDS_MAX).map((n) => (
							<option key={n} value={n}>
								{n}
							</option>
						))}
					</select>
					<div aria-live="polite" className={styles.quiet}>
						{t("cost", rounds * seats)}
					</div>
				</section>
			</div>
			<section aria-labelledby={`${id}crew`} className={`${styles.panel} ${styles.crew}`}>
				<header className={styles.panelHead}>
					<h2 className={styles.heading} id={`${id}crew`}>
						{t("agents")}
					</h2>
					<span aria-live="polite" className={styles.chip}>
						{t("agentCount", seats)}
					</span>
				</header>
				<ol className={styles.agentGrid}>
					{models.map((model, at) => (
						<AgentCard
							caption={t(at === 0 ? "drafter" : "reviewer")}
							control={
								seats > SEATS_MIN && (
									<button
										aria-label={t("removeAgent", at + 1)}
										className={styles.removeAgent}
										onClick={() => remove(at)}
										title={t("removeAgent", at + 1)}
										type="button"
									>
										×
									</button>
								)
							}
							// biome-ignore lint/suspicious/noArrayIndexKey: the card is the ordered seat.
							key={at}
							name={t("agent", at + 1)}
							number={at + 1}
						>
							<ModelPicker
								addProvidersAt={workspace}
								models={rows}
								onChange={(choice) => setPicked((now) => new Map(now).set(at, choice))}
								value={model}
							/>
							<div className={styles.cardTools}>
								{([-1, 1] as const).map((by) => {
									const label = t(by < 0 ? "moveEarlier" : "moveLater", at + 1);
									return (
										<button
											aria-label={label}
											disabled={at + by < 0 || at + by >= seats}
											key={by}
											onClick={() => move(at, by)}
											title={label}
											type="button"
										>
											{by < 0 ? "−1" : "+1"}
										</button>
									);
								})}
							</div>
							{rows !== undefined && model !== null && !isOffered(rows, model) && (
								<span className={styles.problem}>{t("notOffered")}</span>
							)}
						</AgentCard>
					))}
					{seats < SEATS_MAX && (
						<li className={styles.addSlot}>
							<button className={styles.addAgent} onClick={add} type="button">
								<span aria-hidden="true">＋</span>
								{t("addAgent")}
							</button>
						</li>
					)}
				</ol>
				<div className={styles.loop}>
					<span aria-hidden="true">↶</span> {t("backToFirst")}
				</div>
				<div className={styles.row} data-one-for-all>
					<span className={styles.quiet}>{t("oneForAll")}</span>
					<ModelPicker
						addProvidersAt={workspace}
						models={rows}
						onChange={(choice) => seat(models.map(() => choice))}
						value={one ?? null}
					/>
					{seats === SEATS_MAX && <span className={styles.quiet}>{t("addLimit", SEATS_MAX)}</span>}
				</div>
				{recent.length > 0 && (
					<div className={styles.row} data-recent>
						<span className={styles.quiet}>{t("recent")}</span>
						{recent.map((set) => (
							<Button
								disabled={rows === undefined || !set.every((model) => isOffered(rows, model))}
								hierarchy="secondary"
								key={set.map(keyOf).join(" ")}
								onClick={() => seat(set)}
							>
								{set.map((model) => model.model.split("/").at(-1)).join(" · ")}
							</Button>
						))}
					</div>
				)}
				<ErrorLine
					text={
						offered.kind === "failed" ? offered.error : offered.kind === "unavailable" ? offered.why : undefined
					}
				/>
			</section>
			<footer className={styles.runBar}>
				<span className={styles.quiet}>{t("setupLocked")}</span>
				<div className={styles.row}>
					{chosen.length < seats && <span className={styles.quiet}>{t("chooseModels")}</span>}
					<Button disabled={!ready} hierarchy="primary" pending={action.pending} type="submit">
						{t("start")}
					</Button>
				</div>
			</footer>
			<ErrorLine text={action.error} />
		</form>
	);
}
