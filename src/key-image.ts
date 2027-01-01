/** Draws one key as a 144 x 144 SVG: ground, symbol or value, text and the "on" bar. */

import type { ResolvedControl } from "./control-store";
import { DEFAULT_ICONS } from "./default-icons";
import type { CachedIcon } from "./icon-cache";
import { escapeXml, parseSymbol } from "./symbol";

type Look = "off" | "on" | "unavailable" | "offline";

interface Colours {
	ground: string;
	line: string;
	text: string;
}

const GROUND = "#19102F";
const PURPLE = "#BB8DFA";
const COLOURS: Record<Exclude<Look, "on">, Colours> = {
	off: { ground: GROUND, line: "#D6CBEA", text: "#FBF8FF" },
	unavailable: { ground: GROUND, line: "#7A6E96", text: "#8D81A8" },
	offline: { ground: "#1B1B1E", line: "#6E6E76", text: "#85858D" },
};

/** Where the symbol goes, and its PNG. */
interface Box {
	x: number;
	y: number;
	size: number;
}

/**
 * The symbol and the text below it are one group in the middle of the key. The
 * places count the margin of about 2 of 24 units that a symbol keeps.
 */
const WITH_ONE_LINE = { box: { x: 40, y: 18, size: 64 }, baselines: [118] };
const WITH_TWO_LINES = { box: { x: 40, y: 10, size: 64 }, baselines: [100, 126] };
/** A symbol with no text. What it shows has the size of the usual icon-only keys. */
const ALONE: Box = { x: 40, y: 40, size: 64 };
/** A PNG has no margin of its own, so it gets the margin of a symbol. */
const PNG_MARGIN = 5;
/** The widest text line, in pixels. */
const LINE_WIDTH = 136;
/** The sizes of a large value, and of every other text. */
const VALUE_SIZE = 42;
const TEXT_SIZE = 23;
/** Bold is wider than the Semibold of the width estimate. */
const BOLD = 1.1;
/** The attributes of a symbol's root that say how its shapes look. */
const PRESENTATION = new Set([
	"fill",
	"fill-opacity",
	"fill-rule",
	"clip-rule",
	"opacity",
	"stroke",
	"stroke-dasharray",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-miterlimit",
	"stroke-opacity",
	"stroke-width",
]);

function mix(from: string, to: string, part: number): string {
	const channel = (colour: string, at: number) => parseInt(colour.slice(at, at + 2), 16);
	const mixed = [1, 3, 5].map((at) => Math.round(channel(from, at) * (1 - part) + channel(to, at) * part));
	return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function accentOf(value: string | undefined): string {
	return value !== undefined && /^#[0-9a-f]{6}$/i.test(value) ? value : PURPLE;
}

/** A `<g>` and not a nested `<svg>`, because small SVG renderers draw it too. */
function symbol(source: string, colour: string, box: Box): string | undefined {
	const parsed = parseSymbol(source);
	if (!parsed) return undefined;
	const { root, body } = parsed;
	const view = root.get("viewBox")?.trim().split(/[\s,]+/).map(Number) ?? [];
	const [left, top, width, height] = view.length === 4 && view.every(Number.isFinite) && view[2]! > 0 && view[3]! > 0 ? view : [0, 0, 24, 24];
	const scale = box.size / Math.max(width!, height!);
	const x = box.x + (box.size - width! * scale) / 2 - left! * scale;
	const y = box.y + (box.size - height! * scale) / 2 - top! * scale;
	const kept = [...root]
		.filter(([name]) => PRESENTATION.has(name))
		.map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
		.join("");
	const group = `<g transform="translate(${+x.toFixed(4)},${+y.toFixed(4)}) scale(${+scale.toFixed(4)})"${kept}>${body}</g>`;
	return group.replace(/currentColor/gi, colour);
}

function png(data: string, faded: boolean, box: Box): string | undefined {
	if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return undefined;
	const x = box.x + PNG_MARGIN;
	const y = box.y + PNG_MARGIN;
	const size = box.size - 2 * PNG_MARGIN;
	const opacity = faded ? ' opacity="0.4"' : "";
	return `<image x="${x}" y="${y}" width="${size}" height="${size}"${opacity} xlink:href="data:image/png;base64,${data}"/>`;
}

function fallback(look: CachedIcon, on: boolean): string {
	switch (look.kind) {
		case "toggle":
			return on ? DEFAULT_ICONS.toggle_on : DEFAULT_ICONS.toggle;
		case "stepper":
			return look.step === 1 ? DEFAULT_ICONS.stepper_up : DEFAULT_ICONS.stepper_down;
		case "choice":
			return DEFAULT_ICONS.choice;
		default:
			return DEFAULT_ICONS.button;
	}
}

/** The mod's symbol, or else its PNG, or else the default symbol of the kind. */
function picture(look: CachedIcon, on: boolean, colour: string, faded: boolean, box: Box): string {
	let source: string | undefined;
	if (look.kind === "stepper") source = look.step === 1 ? look.iconOn : look.icon;
	else source = (on && look.iconOn) || look.icon;
	return (
		(source ? symbol(source, colour, box) : undefined) ??
		(look.modIcon ? png(look.modIcon, faded, box) : undefined) ??
		symbol(fallback(look, on), colour, box)!
	);
}

/** An estimate of the width of one character in Segoe UI Semibold, 23 px. */
function advance(char: string): number {
	if (/[ijlI.,:;'|! ]/.test(char)) return 6.5;
	if (/[frt()[\]-]/.test(char)) return 9;
	if (/[mwMW@%]/.test(char)) return 20;
	if (/[A-Z]/.test(char)) return 15;
	if (char > "\u2E7F") return 23;
	return 12.5;
}

export function widthOf(text: string): number {
	let width = 0;
	for (const char of text) width += advance(char);
	return width;
}

/** How many code points of `chars` go on one line. */
function fitting(chars: string[], limit: number): number {
	let width = 0;
	let count = 0;
	while (count < chars.length && width + advance(chars[count]!) <= limit) width += advance(chars[count++]!);
	return count;
}

function ellipsis(text: string, limit = LINE_WIDTH): string {
	if (widthOf(text) <= limit) return text;
	const chars = Array.from(text);
	return `${chars.slice(0, fitting(chars, limit - 20)).join("").trimEnd()}…`;
}

/** The text with `sign` after it. A cut takes from the text, so the sign stays. */
function signed(text: string, sign: string, limit = LINE_WIDTH): string {
	return `${ellipsis(text, limit - widthOf(sign))}${sign}`.trim();
}

/** One line, or two: break at a space, and inside a word only when it alone is too wide. */
function wrap(text: string, sign: string): string[] {
	if (widthOf(text + sign) <= LINE_WIDTH) return [`${text}${sign}`];
	const chars = Array.from(text);
	const end = fitting(chars, LINE_WIDTH);
	const space = chars.lastIndexOf(" ", end);
	const cut = space > 0 ? space : end;
	return [chars.slice(0, cut).join(""), signed(chars.slice(cut).join("").trim(), sign)];
}

/** Text on one line, without characters that XML does not allow. */
function clean(text: string): string {
	return text.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/gu, "").trim();
}

function line(text: string, y: number, fill: string, weight: number, size = TEXT_SIZE): string {
	return `<text x="72" y="${y}" fill="${fill}" font-family="Segoe UI" font-size="${size}" font-weight="${weight}" text-anchor="middle">${escapeXml(text)}</text>`;
}

interface Line {
	text: string;
	fill: string;
	weight: number;
}

/** The lines below the symbol: the name, the value, both or none. */
function textLines(look: CachedIcon, value: string, showName: boolean, colours: Colours): Line[] {
	const valueLine = { text: ellipsis(value, LINE_WIDTH - 6), fill: colours.text, weight: 700 };
	if (!showName) return value ? [valueLine] : [];
	const label = clean(look.label);
	const sign = look.kind === "stepper" && look.step !== 0 ? (look.step === 1 ? " +" : " -") : "";
	if (value) return [{ text: signed(label, sign), fill: colours.line, weight: 600 }, valueLine];
	return wrap(label, sign).map((text) => ({ text, fill: colours.text, weight: 600 }));
}

/** What every key has: the ground and the colours of its state, and the bar when on. */
function framed(control: ResolvedControl | undefined, look: CachedIcon | undefined, content: (state: Look, colours: Colours) => string): string {
	const state: Look = !control ? "offline" : !control.available ? "unavailable" : control.on ? "on" : "off";
	const accent = accentOf(look?.accent);
	const colours = state === "on" ? { ground: mix(GROUND, accent, 0.3), line: accent, text: "#FBF8FF" } : COLOURS[state];

	let body = `<rect width="144" height="144" fill="${colours.ground}"/>${content(state, colours)}`;
	if (state === "on") body += `<rect y="138" width="144" height="6" fill="${accent}"/>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">${body}</svg>`;
}

/**
 * Draws the key of a live control. Without one it draws the cached look in
 * offline grey, and without a cache a grey default key.
 */
export function drawKey(control: ResolvedControl | undefined, cached?: CachedIcon, showName = true): string {
	const look = control ?? cached;
	return framed(control, look, (state, colours) => {
		if (!look) return symbol(DEFAULT_ICONS.button, colours.line, ALONE)!;
		const lines = textLines(look, clean(control?.text ?? ""), showName, colours);
		const layout = lines.length === 0 ? undefined : lines.length === 1 ? WITH_ONE_LINE : WITH_TWO_LINES;
		const faded = state === "offline" || state === "unavailable";
		const shown = picture(look, control?.on ?? false, colours.line, faded, layout?.box ?? ALONE);
		return shown + lines.map(({ text, fill, weight }, at) => line(text, layout!.baselines[at]!, fill, weight)).join("");
	});
}

/** The value of a control that sends no text. */
function unsaid(control: ResolvedControl | undefined): string {
	if (!control || control.kind === "stepper") return "-";
	return control.on ? "On" : "Off";
}

/** Draws the key that only shows: the value in large text, the name below, and no symbol. */
export function drawValue(control: ResolvedControl | undefined, cached?: CachedIcon): string {
	const look = control ?? cached;
	return framed(control, look, (_state, colours) => {
		const value = clean(control?.text ?? "") || unsaid(control);
		// A long value gets smaller, down to the size of the other text, and only then is cut.
		const fits = Math.floor((LINE_WIDTH * TEXT_SIZE) / (widthOf(value) * BOLD));
		const size = Math.max(TEXT_SIZE, Math.min(VALUE_SIZE, fits));
		const text = fits >= TEXT_SIZE ? value : ellipsis(value, LINE_WIDTH / BOLD);
		const shown = line(text, 78, colours.text, 700, size);
		return shown + (look ? line(ellipsis(clean(look.label)), 114, colours.line, 600) : "");
	});
}
