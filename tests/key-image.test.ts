import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_ICONS } from "../src/default-icons";
import type { CachedIcon } from "../src/icon-cache";
import { drawKey, drawValue, widthOf } from "../src/key-image";
import type { ResolvedControl } from "../src/control-store";

const SYMBOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path id="off-symbol" d="M1 1h2"/></svg>';
const SYMBOL_ON = '<svg viewBox="0 0 24 24" fill="currentColor"><path id="on-symbol" d="M3 3h2"/></svg>';

const LOOK: CachedIcon = {
	modId: "dejavu",
	modName: "DejaVu",
	control: "record",
	step: 0,
	label: "Record",
	kind: "toggle",
	icon: SYMBOL,
	iconOn: SYMBOL_ON,
	accent: "#FF8266",
	modIcon: "cG5n",
};

function live(change: Partial<ResolvedControl> = {}): ResolvedControl {
	return { ...LOOK, instance: "a", on: false, available: true, ...change };
}

function texts(svg: string): string[] {
	return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]!);
}

/** The path of a default symbol, to know which one a key draws. */
function shape(name: keyof typeof DEFAULT_ICONS): string {
	return DEFAULT_ICONS[name].replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replaceAll("currentColor", "#D6CBEA");
}

describe("icon rules", () => {
	it("holds_the_default_symbols_of_the_plugin_folder", () => {
		const folder = new URL("../com.alaydriem.amml.streamdeck.sdPlugin/imgs/symbols/default/", import.meta.url);
		const files = readdirSync(folder).map((file) => [file.replace(".svg", ""), readFileSync(new URL(file, folder), "utf8").trim()]);
		expect(DEFAULT_ICONS).toEqual(Object.fromEntries(files));
	});

	it("draws_the_mod_symbol_and_the_second_one_when_on", () => {
		const off = drawKey(live());
		expect(off).toContain("off-symbol");
		expect(off).not.toContain("on-symbol");
		expect(off).not.toContain("currentColor");
		expect(drawKey(live({ on: true }))).toContain("on-symbol");
	});

	it("uses_icon_for_step_down_and_icon_on_for_step_up", () => {
		expect(drawKey(live({ kind: "stepper", step: -1 }))).toContain("off-symbol");
		expect(drawKey(live({ kind: "stepper", step: 1 }))).toContain("on-symbol");
	});

	it("draws_the_mod_png_when_there_is_no_symbol", () => {
		const svg = drawKey(live({ icon: undefined, iconOn: undefined }));
		expect(svg).toContain('xlink:href="data:image/png;base64,cG5n"');
		expect(texts(svg)).toEqual(["Record"]);
	});

	it("draws_the_default_symbol_of_the_kind_when_the_mod_sends_nothing", () => {
		const bare = { icon: undefined, iconOn: undefined, modIcon: undefined, accent: undefined };
		expect(drawKey(live({ ...bare, kind: "button" }))).toContain(shape("button"));
		expect(drawKey(live({ ...bare, kind: "choice" }))).toContain(shape("choice"));
		expect(drawKey(live({ ...bare }))).toContain(shape("toggle"));
		expect(drawKey(live({ ...bare, on: true }))).toContain(shape("toggle_on").replaceAll("#D6CBEA", "#BB8DFA"));
		expect(drawKey(live({ ...bare, kind: "stepper", step: -1 }))).toContain(shape("stepper_down"));
		expect(drawKey(live({ ...bare, kind: "stepper", step: 1 }))).toContain(shape("stepper_up"));
	});
});

describe("symbols a key does not trust", () => {
	const bare = drawKey(live({ icon: undefined, iconOn: undefined }));
	const svg = (body: string, root = "") => `<svg viewBox="0 0 24 24"${root}>${body}</svg>`;
	const PATH = '<path d="M1 1h2"/>';

	it.each([
		["a script", svg(`${PATH}<script>alert(1)</script>`)],
		["a foreign object", svg(`${PATH}<foreignObject><p/></foreignObject>`)],
		["an image", svg('<image width="2" height="2"/>')],
		["a use", svg(`${PATH}<use/>`)],
		["a style element", svg(`<style>path{fill:red}</style>${PATH}`)],
		["an event attribute", svg('<path d="M1 1h2" onload="x()"/>')],
		["an event attribute on the root", svg(PATH, ' onclick="x()"')],
		["a link", svg('<path d="M1 1h2" href="http://example.com/"/>')],
		["an old link", svg('<path d="M1 1h2" xlink:href="#a"/>')],
		["a url", svg('<path d="M1 1h2" fill="url(http://example.com/a)"/>')],
		["a url written with entities", svg('<path d="M1 1h2" fill="&#x75;rl(#a)"/>')],
		["a url written with escapes", svg('<path d="M1 1h2" fill="u\\72l(#a)"/>')],
		["a url in a root style", svg(PATH, ' style="fill:url(#a)"')],
		["a stray end tag", svg(`</g>${PATH}`)],
		["a tag left open", svg(`<g>${PATH}`)],
		["a value without quotes", svg("<path d=M1/>")],
		["an attribute twice", svg('<path d="M1 1" d="M2 2"/>')],
		["a bare ampersand", svg('<path d="M1 1h2" id="a&b"/>')],
		["text between shapes", svg(`hello${PATH}`)],
		["two roots", `${svg(PATH)}${svg(PATH)}`],
		["a doctype", `<!DOCTYPE svg>${svg(PATH)}`],
		["no shape", svg("<g></g>")],
	])("draws_as_if_the_mod_sent_none_for_%s", (_name, icon) => {
		expect(drawKey(live({ icon, iconOn: undefined }))).toBe(bare);
	});

	it.each(["&#xD800;", "&#57343;", "&#xFFFE;", "&#65535;", "&#0;", "&#x1F;", "&#x7F;", "&#x9F;"])(
		"draws_as_if_the_mod_sent_none_for_the_reference_%s",
		(reference) => {
			const icon = svg(`<path d="M1 1h2" id="a${reference}"/>`);
			expect(drawKey(live({ icon, iconOn: undefined }))).toBe(bare);
		},
	);

	it("takes_references_to_a_tab_and_to_line_ends", () => {
		const icon = svg('<path d="M1&#9;1&#10;h&#xD;2"/>');
		expect(drawKey(live({ icon, iconOn: undefined }))).toContain('<path d="M1\t1\nh\r2"/>');
	});

	it("keeps_the_shapes_and_drops_what_is_not_on_the_list", () => {
		const icon = `<?xml version="1.0"?>\n<!-- drawn by hand -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style="background:red" class="a" stroke="currentColor"><title>Record</title><g class="b" opacity="0.5"><circle cx="12" cy="12" r="3" style="fill:red" data-name="c"/></g></svg>`;
		const key = drawKey(live({ icon, iconOn: undefined }));
		expect(key).toContain('<g opacity="0.5"><circle cx="12" cy="12" r="3"/></g>');
		expect(key).toContain('stroke="#D6CBEA"');
		for (const gone of ["style", "class", "data-name", "title", "Record</title"]) expect(key).not.toContain(gone);
	});
});

describe("looks", () => {
	it("off", () => {
		const svg = drawKey(live());
		expect(svg).toContain('width="144" height="144" viewBox="0 0 144 144"');
		expect(svg).toContain('fill="#19102F"');
		expect(svg).toContain('stroke="#D6CBEA"');
		expect(svg).not.toContain('y="138"');
	});

	it("on", () => {
		const svg = drawKey(live({ on: true, text: "12:41" }));
		expect(svg).toContain('<rect width="144" height="144" fill="#5E3240"/>');
		expect(svg).toContain('<rect y="138" width="144" height="6" fill="#FF8266"/>');
		expect(texts(svg)).toEqual(["Record", "12:41"]);
		expect(svg).toMatch(/y="100" fill="#FF8266"/);
		expect(svg).toMatch(/y="126"[^>]*font-weight="700"/);
	});

	it("unavailable", () => {
		const svg = drawKey(live({ on: true, available: false }));
		expect(svg).toContain('fill="#19102F"');
		expect(svg).toContain("#7A6E96");
		expect(svg).not.toContain("#FF8266");
		expect(svg).not.toContain('y="138"');
	});

	it("offline_grey_from_the_cache", () => {
		const svg = drawKey(undefined, LOOK);
		expect(svg).toContain('fill="#1B1B1E"');
		expect(svg).toContain('stroke="#6E6E76"');
		expect(svg).toContain("off-symbol");
		expect(svg).not.toContain("#FF8266");
		expect(texts(svg)).toEqual(["Record"]);
	});

	it("a_grey_default_key_without_a_control_or_a_cache", () => {
		const svg = drawKey(undefined);
		expect(svg).toContain('fill="#1B1B1E"');
		expect(svg).toContain('stroke="#6E6E76"');
		expect(texts(svg)).toEqual([]);
	});

	it("an_accent_that_is_not_a_colour_gives_the_launcher_purple", () => {
		const svg = drawKey(live({ on: true, accent: '"/><script/>' }));
		expect(svg).not.toContain("script");
		expect(svg).toContain('fill="#BB8DFA"');
	});
});

describe("text", () => {
	it("label_and_text_are_escaped", () => {
		const svg = drawKey(live({ label: '<b>&"', text: '<b>&"' }));
		expect(texts(svg)).toEqual(["&lt;b&gt;&amp;&quot;", "&lt;b&gt;&amp;&quot;"]);
		expect(svg).not.toContain("<b>");
	});

	it("a_long_label_uses_two_lines_then_an_ellipsis", () => {
		const label = "Toggle the structure outline for every loaded build";
		const two = texts(drawKey(live({ label })));
		expect(two).toHaveLength(2);
		expect(two[0]).toBe("Toggle the");
		expect(two[1]).toMatch(/^structure.*…$/);

		const one = texts(drawKey(live({ label, text: "On" })));
		expect(one).toHaveLength(2);
		expect(one[0]).toMatch(/^Toggle.*…$/);
		expect(one[1]).toBe("On");
	});

	it("a_stepper_key_shows_its_direction", () => {
		const stepper = { kind: "stepper" as const, label: "Layer" };
		expect(texts(drawKey(live({ ...stepper, step: 1 })))).toEqual(["Layer +"]);
		expect(texts(drawKey(live({ ...stepper, step: -1, text: "4" })))).toEqual(["Layer -", "4"]);
		expect(texts(drawKey(undefined, { ...LOOK, ...stepper, step: 1 }))).toEqual(["Layer +"]);
		expect(texts(drawKey(live({ label: "Layer" })))).toEqual(["Layer"]);
	});

	it("a_cut_label_keeps_the_sign", () => {
		const long = { kind: "stepper" as const, step: 1 as const, label: "Toggle the structure outline for every loaded build" };
		const two = texts(drawKey(live(long)));
		expect(two[0]).toBe("Toggle the");
		expect(two[1]).toMatch(/^structur.*… \+$/);
		expect(texts(drawKey(live({ ...long, text: "On" })))[0]).toMatch(/^Toggle.*… \+$/);

		// A label that fits alone, but not with the sign.
		expect(texts(drawKey(live({ ...long, label: "Layer height" })))).toEqual(["Layer", "height +"]);
		expect(texts(drawKey(live({ ...long, label: "Underground" })))).toEqual(["Underground", "+"]);
	});

	it("a_long_word_and_a_long_state_stay_on_the_key", () => {
		const [first, second] = texts(drawKey(live({ label: "Supercalifragilisticexpialidocious" })));
		expect(first!.length).toBeLessThan(14);
		expect(second).toMatch(/…$/);
		expect(texts(drawKey(live({ text: "W".repeat(40) })))[1]).toMatch(/^W{1,7}…$/);
	});
});

const sizeOfValue = (svg: string) => Number(svg.match(/<text x="72" y="78"[^>]*font-size="(\d+)"/)![1]);
const valueOf = (svg: string) => texts(svg)[0]!;

describe("value keys", () => {
	it("a_value_is_large_with_the_name_below", () => {
		const svg = drawValue(live({ on: true, text: "12:41" }));
		expect(texts(svg)).toEqual(["12:41", "Record"]);
		expect(svg).toMatch(/y="78" fill="#FBF8FF"[^>]*font-size="42" font-weight="700"[^>]*>12:41</);
		expect(svg).toMatch(/y="114" fill="#FF8266"[^>]*font-size="23" font-weight="600"[^>]*>Record</);
		expect(svg).toContain('<rect width="144" height="144" fill="#5E3240"/>');
		expect(svg).toContain('<rect y="138" width="144" height="6" fill="#FF8266"/>');
		for (const shapes of ["<g ", "<path", "<image", "off-symbol", "on-symbol"]) expect(svg).not.toContain(shapes);
	});

	it("a_control_with_no_text_says_on_or_off", () => {
		expect(valueOf(drawValue(live()))).toBe("Off");
		expect(valueOf(drawValue(live({ on: true })))).toBe("On");
		expect(valueOf(drawValue(live({ kind: "choice", text: " " })))).toBe("Off");
		expect(valueOf(drawValue(live({ kind: "stepper" })))).toBe("-");

		const offline = drawValue(undefined, { ...LOOK, kind: "stepper", step: 0 });
		expect(texts(offline)).toEqual(["-", "Record"]);
		expect(offline).toContain('fill="#1B1B1E"');
		expect(offline).not.toContain('y="138"');
		expect(texts(drawValue(undefined))).toEqual(["-"]);
	});

	it("a_long_value_gets_smaller_and_then_is_cut", () => {
		const fits = drawValue(live({ text: "Last chunk" }));
		expect(valueOf(fits)).toBe("Last chunk");
		expect(sizeOfValue(fits)).toBeGreaterThanOrEqual(23);
		expect(sizeOfValue(fits)).toBeLessThan(42);

		for (const text of ["Current chunk", "x".repeat(60)]) {
			const cut = drawValue(live({ text }));
			expect(sizeOfValue(cut)).toBe(23);
			expect(valueOf(cut)).toMatch(/…$/);
		}

		for (const text of ["録画中", "録画中録画中録画中", "Last chunk", "2 running", "WWWWWWWW"]) {
			const svg = drawValue(live({ text }));
			expect((widthOf(valueOf(svg)) * sizeOfValue(svg)) / 23).toBeLessThanOrEqual(136);
		}
	});

	it("escapes the value and cuts a long name", () => {
		const svg = drawValue(live({ text: "<b>", label: "Toggle the structure outline for every loaded build" }));
		expect(valueOf(svg)).toBe("&lt;b&gt;");
		expect(texts(svg)[1]).toMatch(/^Toggle.*…$/);
	});
});

/** Where the symbol of a key is drawn. */
function place(svg: string): string | undefined {
	return svg.match(/<g transform="(translate\([^)]*\) scale\([^)]*\))"/)?.[1];
}

const baselines = (svg: string) => [...svg.matchAll(/<text x="72" y="(\d+)"/g)].map((match) => Number(match[1]));

/** The box of a symbol on a key that shows nothing else. */
const ALONE = "translate(40,40) scale(2.6667)";

describe("layout", () => {
	it("centres the symbol and one line of name as one group", () => {
		const svg = drawKey(live());
		expect(place(svg)).toBe("translate(40,18) scale(2.6667)");
		expect(baselines(svg)).toEqual([118]);
	});

	it("moves the group up for two lines", () => {
		for (const svg of [drawKey(live({ label: "Toggle the structure outline" })), drawKey(live({ text: "70%" }))]) {
			expect(place(svg)).toBe("translate(40,10) scale(2.6667)");
			expect(baselines(svg)).toEqual([100, 126]);
		}
	});

	it("shows only the symbol in the middle without the name", () => {
		const svg = drawKey(live({ on: true }), undefined, false);
		expect(texts(svg)).toEqual([]);
		expect(place(svg)).toBe(ALONE);
		expect(svg).toContain('y="138"');
		expect(place(drawKey(undefined, LOOK, false))).toBe(ALONE);
	});

	it("shows a PNG of the mod in the middle without the name", () => {
		const svg = drawKey(live({ icon: undefined, iconOn: undefined }), undefined, false);
		expect(svg).toContain('<image x="45" y="45" width="54" height="54"');
	});

	it("shows the value under the symbol without the name", () => {
		const svg = drawKey(live({ kind: "stepper", step: 1, text: "70%" }), undefined, false);
		expect(texts(svg)).toEqual(["70%"]);
		expect(place(svg)).toBe("translate(40,18) scale(2.6667)");
		expect(baselines(svg)).toEqual([118]);
	});

	it("centres the default symbol of a key with no known look, as the picture of the manifest", () => {
		const image = new URL("../com.alaydriem.amml.streamdeck.sdPlugin/imgs/actions/control/key.svg", import.meta.url);
		for (const showName of [true, false]) expect(place(drawKey(undefined, undefined, showName))).toBe(ALONE);
		expect(place(readFileSync(image, "utf8"))).toBe(ALONE);
	});
});
