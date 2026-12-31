/**
 * Reads the symbol of a mod and writes its shapes again from an allow list, so
 * that no other part of the text reaches a key.
 */

export interface Symbol {
	/** The attributes of the root element, with decoded values. */
	root: Map<string, string>;
	/** The shapes, as XML. */
	body: string;
}

const SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
/** Allowed, and left out with their text. */
const NOTES = new Set(["title", "desc"]);

const ATTRIBUTES = new Set([
	"id",
	"d",
	"cx",
	"cy",
	"r",
	"rx",
	"ry",
	"x",
	"y",
	"x1",
	"y1",
	"x2",
	"y2",
	"width",
	"height",
	"points",
	"pathLength",
	"transform",
	"fill",
	"fill-opacity",
	"fill-rule",
	"clip-rule",
	"opacity",
	"stroke",
	"stroke-dasharray",
	"stroke-dashoffset",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-miterlimit",
	"stroke-opacity",
	"stroke-width",
	"vector-effect",
	"paint-order",
]);

const PROLOG = /^\uFEFF?\s*(?:<\?xml\s[^<>]*\?>)?/;
const COMMENT = /<!--[\s\S]*?-->/g;
const NOT_XML = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|\p{Cs}/u;
/** What a character reference must not name: controls but tab and line ends, surrogates and non-characters. */
const NOT_A_REFERENCE = /(?![\t\n\r])[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u;
/** Text, an end tag, or a start tag with quoted attributes. */
const TOKEN = /([^<]+)|<\/([A-Za-z][\w.:-]*)\s*>|<([A-Za-z][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTRIBUTE = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const REFERENCE = /&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([0-9a-fA-F]{1,6}));|&/g;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function escapeXml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function decode(value: string): string | undefined {
	let valid = true;
	const text = value.replace(REFERENCE, (_all, name?: string, decimal?: string, hex?: string) => {
		if (name) return NAMED[name]!;
		const code = decimal ? Number(decimal) : parseInt(hex ?? "", 16);
		if (code <= 0x10ffff) {
			const char = String.fromCodePoint(code);
			if (!NOT_A_REFERENCE.test(char)) return char;
		}
		valid = false;
		return "";
	});
	return valid ? text : undefined;
}

/**
 * Undefined when an attribute runs code or points at something, or is not
 * well-formed. A backslash can hide such a value, so it counts too.
 */
function attributesOf(source: string): Map<string, string> | undefined {
	const attributes = new Map<string, string>();
	for (const [, name, double, single] of source.matchAll(ATTRIBUTE)) {
		const value = decode(double ?? single ?? "");
		if (value === undefined || attributes.has(name!)) return undefined;
		if (/^on|(?:^|:)href$/i.test(name!) || /url\s*\(|\\/i.test(value)) return undefined;
		attributes.set(name!, value);
	}
	return attributes;
}

function tag(name: string, attributes: Map<string, string>, selfClosing: boolean): string {
	const kept = [...attributes]
		.filter(([key]) => ATTRIBUTES.has(key))
		.map(([key, value]) => ` ${key}="${escapeXml(value)}"`);
	return `<${name}${kept.join("")}${selfClosing ? "/" : ""}>`;
}

/** Undefined unless the source is one well-formed `<svg>` with at least one shape and nothing that is refused. */
export function parseSymbol(source: string): Symbol | undefined {
	if (NOT_XML.test(source)) return undefined;
	const text = source.replace(PROLOG, "").replace(COMMENT, "").trim();
	const open: string[] = [];
	let root: Map<string, string> | undefined;
	let body = "";
	let shapes = 0;
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < text.length) {
		const token = TOKEN.exec(text);
		if (!token) return undefined;
		const [, words, end, start, rest, selfClosing] = token;
		const inNote = open.some((name) => NOTES.has(name));
		if (words !== undefined) {
			if (!inNote && words.trim() !== "") return undefined;
		} else if (end !== undefined) {
			if (open.pop() !== end) return undefined;
			if (open.length > 0 && !NOTES.has(end)) body += `</${end}>`;
		} else {
			const attributes = attributesOf(rest!);
			if (!attributes || inNote) return undefined;
			if (!root) {
				if (start !== "svg" || selfClosing) return undefined;
				root = attributes;
			} else {
				// A second root, or an element that is not on the list.
				if (open.length === 0 || !(start === "g" || SHAPES.has(start!) || NOTES.has(start!))) return undefined;
				if (SHAPES.has(start!)) shapes += 1;
				if (!NOTES.has(start!)) body += tag(start!, attributes, selfClosing !== "");
			}
			if (!selfClosing) open.push(start!);
		}
	}
	return root && open.length === 0 && shapes > 0 ? { root, body } : undefined;
}
