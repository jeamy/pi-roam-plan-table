// The plan on the page: a version drawn passage by passage, each with a way to say something about it; what changed since
// the version before; and the editor a person writes the next version in.
import { Diagram, MarkdownBlock, MarkdownRoot, useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { Button } from "@earendil-works/elanor-react";
import { int, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import { ErrorLine, plugin, useAction, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useId, useMemo, useState } from "react";
import { NOTE_MAX, PATH_MAX, PLAN_MAX, QUOTE_MAX } from "./contract.ts";
import { diffLines } from "./diff.ts";
import { splitGraph } from "./graph.ts";
import { messages } from "./messages.ts";
import { planTablePlugin } from "./plugin.ts";
import { fileNameOf, mayEdit, type TableState } from "./rules.ts";
import styles from "./table.module.css";
import { type Held, numbers, type Write } from "./view-types.ts";

/** A plan being written: from version `from`, begun when `base` was the newest. It outlives a reload. */
type Draft = { from: number; base: number; text: string };
const Drafts = plugin(planTablePlugin.name).pageSlot<Draft | null>("draft", {
	initial: null,
	stored: { version: 1, schema: union([obj({ from: int(), base: int(), text: str() }), nul()]) },
});

type PlanProps = { table: string; held: Held; state: TableState; version: number; onPick: (version: number) => void };

/** One version of the plan: drawn, compared with the one before, or being edited. */
export function Plan({ table, held, state, version, onPick }: PlanProps) {
	const { versions } = state;
	const { write } = held.can;
	const { t } = useMessages(messages);
	const [changes, setChanges] = useState(false);
	const [copied, setCopied] = useState(0);
	const { texts, error } = usePlans(held, version, changes && version > 1);
	const text = texts.get(version);
	const before = texts.get(version - 1);
	const lines = useMemo(
		() => (changes && text !== undefined && before !== undefined ? diffLines(before, text) : undefined),
		[changes, text, before],
	);
	const shown = useMemo(() => splitGraph(text ?? ""), [text]);
	const action = useAction(held);
	const [draft, setDraft] = usePageSlot(Drafts, table);
	const [saving, setSaving] = useState(false);
	const edit = async () => {
		if (write === undefined || text === undefined) return;
		if (state.phase === "running" && (await action.run((ctx) => write.pause(ctx))).kind !== "done") return;
		setDraft({ from: version, base: versions, text });
	};
	const save = async (written: string) => {
		if (write === undefined) return;
		const result = await action.run((ctx) => write.edit({ base: versions, text: written.trim() }, ctx));
		if (result.kind !== "done") return;
		setDraft(null);
		onPick(versions + 1);
	};
	const isByPerson = (n: number) => state.edits.some((each) => each.version === n);
	const copy = async () => {
		if (text === undefined) return;
		await navigator.clipboard.writeText(text);
		setCopied(version);
	};
	const compared = changes && version > 1;
	return (
		<>
			<span data-print-version="" hidden>
				{t(isByPerson(version) ? "versionByUser" : "versionOf", version)}
			</span>
			{draft !== null && write !== undefined ? (
				<div data-print-exclude="">
					<Editor
						draft={draft}
						error={action.error}
						onCancel={() => setDraft(null)}
						onChange={(written) => setDraft({ ...draft, text: written })}
						onSave={save}
						pending={action.pending}
						state={state}
					/>
				</div>
			) : (
				<>
					<div className={styles.row} data-print-exclude="">
						<select
							aria-label={t("version")}
							onChange={(event) => onPick(Number(event.currentTarget.value))}
							value={version}
						>
							{numbers(1, versions)
								.toReversed()
								.map((n) => (
									<option key={n} value={n}>
										{isByPerson(n) ? t("versionByUser", n) : t("versionOf", n)}
									</option>
								))}
						</select>
						{version > 1 && (
							<label data-print-exclude="">
								<input checked={changes} onChange={() => setChanges(!changes)} type="checkbox" /> {t("changes")}
							</label>
						)}
						<Button disabled={text === undefined} hierarchy="tertiary" onClick={copy}>
							{copied === version ? t("copied") : t("copy")}
						</Button>
						{write !== undefined && (
							<Button disabled={text === undefined} hierarchy="tertiary" onClick={edit} pending={action.pending}>
								{state.phase === "running" ? t("pauseAndEdit") : t("edit")}
							</Button>
						)}
						{write !== undefined && (
							<Button
								aria-expanded={saving}
								disabled={text === undefined}
								hierarchy="tertiary"
								onClick={() => setSaving(!saving)}
							>
								{t("saveAs")}
							</Button>
						)}
					</div>
					{saving && write !== undefined && text !== undefined && (
						<SaveAs
							held={held}
							key={version}
							onDone={() => setSaving(false)}
							start={state.saveTo.path || `docs/${fileNameOf(text)}`}
							version={version}
							write={write}
						/>
					)}
					<ErrorLine text={error ?? action.error} />
					{text === undefined || (compared && before === undefined)
						? error === undefined && (
								<p className={styles.quiet} data-print-exclude="">
									{t("loading")}
								</p>
							)
						: compared &&
							(lines === undefined ? (
								<p className={styles.quiet} data-print-exclude="">
									{t("tooLong")}
								</p>
							) : (
								<div className={styles.diff} data-plan-diff={version} data-print-exclude="">
									{lines.map((line, at) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: the lines of one comparison never move.
										<div className={line.kind === "same" ? undefined : styles[line.kind]} key={at}>
											{line.text === "" ? " " : line.text}
										</div>
									))}
								</div>
							))}
				</>
			)}
			{text !== undefined && text !== "" && (
				<div
					className={styles.plan}
					data-plan={version}
					hidden={(draft !== null && write !== undefined) || compared}
				>
					<Passages
						graph={shown.graph}
						held={held}
						key={version}
						text={shown.rest}
						version={version}
						write={write}
					/>
				</div>
			)}
		</>
	);
}

/** The texts of the version shown and, `withBefore`, the one before it; a version never changes, so each is read once. */
function usePlans(held: Held, version: number, withBefore: boolean) {
	const action = useAction(held);
	const [texts, setTexts] = useState<ReadonlyMap<number, string>>(new Map());
	const read = held.can.read;
	const load = useEffectEvent((from: NonNullable<typeof read>, wanted: number) =>
		action.overlap((ctx) => from.plan({ version: wanted }, ctx)),
	);
	useEffect(() => {
		if (read === undefined) return;
		let gone = false;
		for (const wanted of withBefore ? [version, version - 1] : [version]) {
			if (texts.has(wanted)) continue;
			void load(read, wanted).then((result) => {
				if (!gone && result.kind === "done") setTexts((now) => new Map(now).set(wanted, result.value));
			});
		}
		return () => {
			gone = true;
		};
	}, [read, version, withBefore, texts]);
	return { texts, error: action.error };
}

type SaveAsProps = { held: Held; write: Write; version: number; start: string; onDone: () => void };

/** Asks for a file or folder and saves the version there; another file in its place only after a second press. */
function SaveAs({ held, write, version, start, onDone }: SaveAsProps) {
	const { t } = useMessages(messages);
	const id = useId();
	const action = useAction(held);
	const [path, setPath] = useState(start);
	const [there, setThere] = useState<string>();
	const save = async (overwrite: boolean) => {
		const result = await action.run((ctx) => write.save({ version, path: path.trim(), overwrite }, ctx));
		if (result.kind !== "done") return;
		if (result.value.kind === "saved") onDone();
		else setThere(result.value.path);
	};
	return (
		<form
			className={styles.saveAs}
			data-save-as
			onSubmit={(event) => {
				event.preventDefault();
				if (path.trim() !== "") void save(false);
			}}
		>
			<label className={styles.label} htmlFor={id}>
				{t("savePath")}
			</label>
			<div className={styles.row}>
				<input
					id={id}
					maxLength={PATH_MAX}
					onChange={(event) => {
						setPath(event.currentTarget.value);
						setThere(undefined);
					}}
					spellCheck={false}
					type="text"
					value={path}
				/>
				<Button disabled={path.trim() === ""} hierarchy="primary" pending={action.pending} type="submit">
					{t("saveNow", version)}
				</Button>
				<Button hierarchy="tertiary" onClick={onDone} type="button">
					{t("cancel")}
				</Button>
			</div>
			{there === undefined ? (
				<div className={styles.quiet}>{t("saveHint")}</div>
			) : (
				<div className={styles.row} role="alert">
					<span className={styles.problem}>{t("fileThere", there)}</span>
					<Button hierarchy="secondary" onClick={() => save(true)} pending={action.pending} type="button">
						{t("overwrite")}
					</Button>
				</div>
			)}
			<ErrorLine text={action.error} />
		</form>
	);
}

type EditorProps = {
	draft: Draft;
	state: TableState;
	error: string | undefined;
	pending: boolean;
	onChange: (text: string) => void;
	onSave: (text: string) => void;
	onCancel: () => void;
};

function Editor({ draft, state, error, pending, onChange, onSave, onCancel }: EditorProps) {
	const { t } = useMessages(messages);
	const id = useId();
	const free = mayEdit(state);
	return (
		<div className={styles.field} data-plan-editor>
			<label className={styles.label} htmlFor={id}>
				{t("editing", draft.from, state.versions + 1)}
			</label>
			{draft.base !== state.versions && <div className={styles.problem}>{t("newer", state.versions)}</div>}
			<textarea
				className={styles.editor}
				id={id}
				maxLength={PLAN_MAX}
				onChange={(event) => onChange(event.currentTarget.value)}
				spellCheck={false}
				value={draft.text}
			/>
			<div className={styles.row}>
				<Button
					disabled={!free || draft.text.trim() === ""}
					hierarchy="primary"
					onClick={() => onSave(draft.text)}
					pending={pending}
				>
					{t("save", state.versions + 1)}
				</Button>
				<Button hierarchy="tertiary" onClick={onCancel}>
					{t("discard")}
				</Button>
				<span className={styles.quiet}>{free ? t("editHint") : t("editBusy")}</span>
			</div>
			<ErrorLine text={error} />
		</div>
	);
}

type PassagesProps = {
	graph: string | undefined;
	text: string;
	version: number;
	held: Held;
	write: Write | undefined;
};

/** The plan's blocks, each with a button to suggest something about it. */
function Passages({ graph, text, version, held, write }: PassagesProps) {
	const { t } = useMessages(messages);
	const { settled, open } = useMarkdownBlocks(text);
	const [about, setAbout] = useState<string>();
	const passage = (key: string, quote: string, drawn: ReactNode) => (
		<div className={about === key ? styles.passageOpen : styles.passage} data-passage={key} key={key}>
			{drawn}
			{write !== undefined && about !== key && quote.trim() !== "" && (
				<button className={styles.suggest} onClick={() => setAbout(key)} type="button">
					{t("suggest")}
				</button>
			)}
			{write !== undefined && about === key && (
				<Suggest
					held={held}
					onDone={() => setAbout(undefined)}
					quote={quote.trim().slice(0, QUOTE_MAX)}
					version={version}
					write={write}
				/>
			)}
		</div>
	);
	return (
		<>
			{graph !== undefined &&
				passage(
					"graph",
					graph,
					<div className={styles.graph} data-plan-graph={version}>
						<Diagram label={t("graph")} source={graph} />
					</div>,
				)}
			<MarkdownRoot>
				{[...settled, ...open].map((block) =>
					passage(String(block.start), block.source, <MarkdownBlock block={block} />),
				)}
			</MarkdownRoot>
		</>
	);
}

type SuggestProps = { held: Held; write: Write; version: number; quote: string; onDone: () => void };

function Suggest({ held, write, version, quote, onDone }: SuggestProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [text, setText] = useState("");
	const send = async () => {
		const result = await action.run((ctx) => write.suggest({ version, quote, text: text.trim() }, ctx));
		if (result.kind === "done") onDone();
	};
	return (
		<div className={styles.field} data-print-exclude="">
			<textarea
				aria-label={t("suggestion")}
				// biome-ignore lint/a11y/noAutofocus: it opens on the person's press, to be written in.
				autoFocus
				maxLength={NOTE_MAX}
				onChange={(event) => setText(event.currentTarget.value)}
				placeholder={t("suggestion")}
				rows={3}
				value={text}
			/>
			<div className={styles.row}>
				<Button disabled={text.trim() === ""} hierarchy="secondary" onClick={send} pending={action.pending}>
					{t("send")}
				</Button>
				<Button hierarchy="tertiary" onClick={onDone}>
					{t("cancel")}
				</Button>
				<span className={styles.quiet}>{t("noteHint")}</span>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
