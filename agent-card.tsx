// A seat in the plan's fixed turn order. Used before and after the run starts.
import type { ReactNode } from "react";
import styles from "./table.module.css";

type Tone = "idle" | "active" | "paused" | "failed" | "done";

export function AgentCard({
	number,
	name,
	caption,
	tone = "idle",
	control,
	children,
}: {
	number: number;
	name: string;
	caption: string;
	tone?: Tone;
	control?: ReactNode;
	children: ReactNode;
}) {
	return (
		<li className={styles.agentCard} data-seat={number - 1} data-seat-tone={tone}>
			<div className={styles.cardHead}>
				<span aria-hidden="true" className={styles.badge}>
					{String(number).padStart(2, "0")}
				</span>
				<div className={styles.cardName}>
					<strong>{name}</strong>
					<span className={styles.quiet}>{caption}</span>
				</div>
				{control}
			</div>
			{children}
		</li>
	);
}
