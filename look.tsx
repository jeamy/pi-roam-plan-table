// A personal, plug-in-local style. It does not change Pi's theme or other views.
import { oneOf } from "@earendil-works/pi-roam/v1";
import { plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { planTablePlugin } from "./plugin.ts";
import styles from "./table.module.css";

const LOOKS = ["pi", "neon", "flight"] as const;
type Look = (typeof LOOKS)[number];
const BoardLook = plugin(planTablePlugin.name).pageSlot<Look>("board-look", {
	initial: "pi",
	stored: { version: 1, schema: oneOf(...LOOKS) },
});

export const useBoardLook = () => usePageSlot(BoardLook);

export function LookPicker({ look, onChange }: { look: Look; onChange: (look: Look) => void }) {
	const { t } = useMessages(messages);
	return (
		<label className={styles.lookPicker}>
			{t("look")}
			<select onChange={(event) => onChange(event.currentTarget.value as Look)} value={look}>
				<option value="pi">{t("piLook")}</option>
				<option value="neon">Neon</option>
				<option value="flight">Flight Plan</option>
			</select>
		</label>
	);
}
