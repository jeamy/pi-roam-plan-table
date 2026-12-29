// More rounds: the table stays stopped until the person confirms the next run.
import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useId, useRef, useState } from "react";
import { NOTE_MAX, ROUNDS_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./table.module.css";
import { numbers } from "./view-types.ts";

export function RoundControls({
	pending,
	onStart,
}: {
	pending: boolean;
	onStart: (rounds: number, text: string) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	const [rounds, setRounds] = useState(1);
	const [open, setOpen] = useState(false);
	const [text, setText] = useState("");
	const opener = useRef<HTMLButtonElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		if (open) input.current?.focus();
	}, [open]);
	const close = () => {
		setText("");
		setOpen(false);
		opener.current?.focus();
	};
	return (
		<>
			<div className={styles.row} data-print-exclude="">
				<Button
					aria-controls={open ? `${id}-form` : undefined}
					aria-expanded={open}
					disabled={pending}
					hierarchy="secondary"
					onClick={() => (open ? close() : setOpen(true))}
					ref={opener}
				>
					{t("more")}
				</Button>
				<select
					aria-label={t("rounds")}
					disabled={pending}
					onChange={(event) => setRounds(Number(event.currentTarget.value))}
					value={rounds}
				>
					{numbers(1, ROUNDS_MAX).map((n) => (
						<option key={n} value={n}>
							{t("moreRounds", n)}
						</option>
					))}
				</select>
			</div>
			{open && (
				<form
					className={styles.moreForm}
					data-print-exclude=""
					id={`${id}-form`}
					onSubmit={(event) => {
						event.preventDefault();
						if (!pending) onStart(rounds, text.trim());
					}}
				>
					<label className={styles.label} htmlFor={`${id}-note`}>
						{t("moreNote")}
					</label>
					<textarea
						aria-describedby={`${id}-hint`}
						disabled={pending}
						id={`${id}-note`}
						maxLength={NOTE_MAX}
						onChange={(event) => setText(event.currentTarget.value)}
						ref={input}
						rows={3}
						value={text}
					/>
					<div className={styles.quiet} id={`${id}-hint`}>
						{t("moreNoteHint")}
					</div>
					<div className={styles.row}>
						<Button hierarchy="primary" pending={pending} type="submit">
							{t("startMore", rounds)}
						</Button>
						<Button disabled={pending} hierarchy="tertiary" onClick={close} type="button">
							{t("cancel")}
						</Button>
					</div>
				</form>
			)}
		</>
	);
}
