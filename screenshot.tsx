// Render the table's scrollable content to a PNG in the browser, without sending it to the server.
import { Button } from "@earendil-works/elanor-react";
import { DownloadIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { zipSync } from "fflate";
import { toSvg } from "html-to-image";
import { type RefObject, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./table.module.css";

// Stay below the canvas budget of mobile browsers, without shrinking a long board.
const EDGE = 8192;
const PIXELS = 16_000_000;
const ROW_HEIGHT = 1_800;
const OVERLAP = 48;

/** Don't load external media or capture embedded pages as part of a plan export. */
function include(node: HTMLElement): boolean {
	if (!(node instanceof Element)) return true;
	if (node.matches("[data-screenshot-exclude], [hidden], iframe, object, embed, video, audio, link")) return false;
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

type Export = { blob: Blob; extension: "png" | "zip" };

/** Rasterizes one strip at its final resolution, without ever making a canvas of the whole board. */
async function renderStrip(svg: Element, width: number, top: number, height: number, scale: number): Promise<Blob> {
	const w = Math.floor(width * scale);
	const h = Math.floor(height * scale);
	svg.setAttribute("width", String(w));
	svg.setAttribute("height", String(h));
	svg.setAttribute("viewBox", `0 ${top} ${width} ${height}`);
	const image = new Image();
	image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	try {
		const pixels = canvas.getContext("2d");
		if (!pixels) throw new Error("Browser did not provide a canvas");
		pixels.drawImage(image, 0, 0, w, h);
		if (!pixels.getImageData(1, 1, 1, 1).data[3]) throw new Error("Browser did not render the board");
		return await new Promise((resolve, reject) => {
			canvas.toBlob((blob) => {
				if (blob && blob.size > 0) resolve(blob);
				else reject(new Error("Browser did not encode a PNG"));
			}, "image/png");
		});
	} finally {
		canvas.width = 0;
		canvas.height = 0;
	}
}

async function capture(board: HTMLElement): Promise<Export> {
	if (!board.isConnected || board.clientWidth < 2 || board.scrollHeight < 2) throw new Error("Board is not visible");
	const width = board.clientWidth;
	const height = board.scrollHeight;
	const scale = Math.min(2, EDGE / width);
	if (scale < 1) throw new Error("Board is too wide to export without scaling down");
	const stripHeight = Math.min(ROW_HEIGHT, Math.floor(EDGE / scale), Math.floor(PIXELS / (width * scale * scale)));
	const snap = await toSvg(board, {
		width,
		height,
		filter: include,
		// Use the browser's fallback fonts. Do not fetch webfonts or cross-origin assets for a screenshot.
		skipFonts: true,
		fetchRequestInit: { mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(10_000) },
		includeQueryParams: true,
		imagePlaceholder: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E",
		onImageErrorHandler: () => undefined,
		style: { overflow: "visible", maxHeight: "none", minHeight: "0", margin: "0" },
	});
	const xml = decodeURIComponent(snap.slice(snap.indexOf(",") + 1));
	const svg = new DOMParser().parseFromString(xml, "image/svg+xml").documentElement;
	const content = svg.firstElementChild;
	if (svg.localName !== "svg" || content?.localName !== "foreignObject") throw new Error("Invalid board snapshot");
	// Keep the full layout fixed while changing only the SVG viewport for each strip.
	content.setAttribute("width", String(width));
	content.setAttribute("height", String(height));
	if (height <= stripHeight) return { blob: await renderStrip(svg, width, 0, height, scale), extension: "png" };
	const files: Record<string, Uint8Array> = {};
	const step = stripHeight - OVERLAP;
	const count = Math.ceil((height - OVERLAP) / step);
	for (let index = 0; index < count; index++) {
		if (!board.isConnected) throw new Error("Board was closed");
		const top = index * step;
		const image = await renderStrip(svg, width, top, Math.min(stripHeight, height - top), scale);
		files[`plan-table-${String(index + 1).padStart(Math.max(2, String(count).length), "0")}.png`] = new Uint8Array(
			await image.arrayBuffer(),
		);
	}
	// PNGs are already compressed; store them in the ZIP without another compression pass.
	const bytes = new Uint8Array(zipSync(files, { level: 0 }));
	return { blob: new Blob([bytes], { type: "application/zip" }), extension: "zip" };
}

function download({ blob, extension }: Export): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	const time = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
	link.href = url;
	link.download = `plan-table-${time.replace("T", "-")}.${extension}`;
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
			const screenshot = await capture(node);
			if (node.isConnected) download(screenshot);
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
