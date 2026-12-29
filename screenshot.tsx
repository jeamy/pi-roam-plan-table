// Render the table's scrollable content to a PNG in the browser, without sending it to the server.
import { Button } from "@earendil-works/elanor-react";
import { DownloadIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { toCanvas } from "html-to-image";
import { type RefObject, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./table.module.css";

// Stay below the canvas budget of mobile browsers. Very tall tables are scaled rather than cut off.
const EDGE = 8192;
const PIXELS = 16_000_000;

/** Don't load external media or capture embedded pages as part of a plan export. */
function include(node: HTMLElement): boolean {
	if (!(node instanceof Element)) return true;
	if (node.matches("[data-screenshot-exclude], iframe, object, embed, video, audio, link")) return false;
	const src =
		node instanceof HTMLImageElement
			? node.currentSrc || node.src
			: node instanceof SVGImageElement
				? node.href.baseVal
				: undefined;
	if (src === undefined) return true;
	const url = new URL(src, document.baseURI);
	return url.protocol === "data:" || url.origin === location.origin;
}

async function capture(board: HTMLElement): Promise<Blob> {
	if (!board.isConnected || board.clientWidth === 0 || board.scrollHeight === 0)
		throw new Error("Board is not visible");
	const width = board.clientWidth;
	const height = board.scrollHeight;
	const pixelRatio = Math.min(
		devicePixelRatio || 1,
		2,
		EDGE / width,
		EDGE / height,
		Math.sqrt(PIXELS / (width * height)),
	);
	const canvas = await toCanvas(board, {
		width,
		height,
		pixelRatio,
		filter: include,
		// Use the browser's fallback fonts. Do not fetch webfonts or cross-origin assets for a screenshot.
		skipFonts: true,
		fetchRequestInit: { mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(10_000) },
		includeQueryParams: true,
		imagePlaceholder: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E",
		onImageErrorHandler: () => undefined,
		style: { overflow: "visible", maxHeight: "none", minHeight: "0", margin: "0" },
	});
	const pixels = canvas.getContext("2d");
	if (!pixels?.getImageData(0, 0, 1, 1).data[3]) throw new Error("Browser did not render the board");
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob && blob.size > 0) resolve(blob);
			else reject(new Error("Browser did not encode a PNG"));
		}, "image/png");
	});
}

function download(blob: Blob): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	const time = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
	link.href = url;
	link.download = `plan-table-${time.replace("T", "-")}.png`;
	try {
		document.body.append(link);
		link.click();
	} finally {
		link.remove();
		// A browser may read the object URL after the click returns.
		setTimeout(() => URL.revokeObjectURL(url), 30_000);
	}
}

export function Screenshot({ board }: { board: RefObject<HTMLDivElement | null> }) {
	const { t } = useMessages(messages);
	const [pending, setPending] = useState(false);
	const [failed, setFailed] = useState(false);
	const save = async () => {
		const node = board.current;
		if (node === null || pending) return;
		setPending(true);
		setFailed(false);
		try {
			const blob = await capture(node);
			if (node.isConnected) download(blob);
		} catch {
			setFailed(true);
		} finally {
			setPending(false);
		}
	};
	return (
		<div className={styles.screenshot} data-screenshot-exclude="">
			<Button density="compact" hierarchy="secondary" iconStart={<DownloadIcon />} onClick={save} pending={pending}>
				{t("screenshot")}
			</Button>
			{failed && (
				<div className={styles.problem} role="alert">
					{t("screenshotFailed")}
				</div>
			)}
		</div>
	);
}
