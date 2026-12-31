/**
 * Draws nine sample keys to SVG files and one contact sheet, `sheet.html`.
 * Usage: node scripts/sample-keys.mjs <out folder> <symbols folder> <mod icon.png>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const [out, symbols, iconPng] = process.argv.slice(2);
if (!iconPng) throw new Error("usage: node scripts/sample-keys.mjs <out folder> <symbols folder> <mod icon.png>");

const server = await createServer({
	configFile: false,
	root: fileURLToPath(new URL("..", import.meta.url)),
	server: { middlewareMode: true, hmr: false, ws: false },
	logLevel: "warn",
});
const { drawKey } = await server.ssrLoadModule("/src/key-image.ts");
await server.close();

const symbol = (path) => readFileSync(join(symbols, `${path}.svg`), "utf8");
const look = (modId, control, label, rest = {}) => ({
	modId,
	modName: modId,
	control,
	label,
	kind: "toggle",
	step: 0,
	...rest,
});
const live = (cached, rest = {}) => ({ ...cached, instance: "a", on: false, available: true, ...rest });

const record = look("dejavu", "record", "Record", {
	icon: symbol("dejavu/record"),
	iconOn: symbol("dejavu/record_on"),
	accent: "#FF8266",
});
const freecam = look("freecam", "freecam", "Freecam", { icon: symbol("freecam/freecam"), accent: "#6FB3FF" });
const mobs = look("levels", "mobs", "Mobs", { icon: symbol("levels/mobs"), accent: "#FFCF4D" });
const opacity = look("stratum", "opacity", "Opacity", {
	kind: "stepper",
	step: 1,
	icon: symbol("stratum/opacity_down"),
	iconOn: symbol("stratum/opacity_up"),
	accent: "#30E4DC",
});

const keys = {
	"1-off": drawKey(live(freecam)),
	"2-on": drawKey(live(freecam, { on: true })),
	"3-state-text": drawKey(live(record, { on: true, text: "12:41" })),
	"4-unavailable": drawKey(live(mobs, { available: false })),
	"5-offline": drawKey(undefined, freecam),
	"6-stepper": drawKey(live(opacity, { text: "70%" })),
	"7-mod-png": drawKey(
		live(look("other", "thing", "A mod with no symbol", { modIcon: readFileSync(iconPng).toString("base64") })),
	),
	"8-default-symbol": drawKey(live(look("other", "switch", "Switch", { modIcon: undefined }))),
	"9-two-running": drawKey(live(record, { available: false, text: "2 running" })),
};

mkdirSync(out, { recursive: true });
for (const [name, svg] of Object.entries(keys)) writeFileSync(join(out, `${name}.svg`), svg);

// Each key is its own <img>, so no two pictures share ids.
const cells = Object.keys(keys).map(
	(name) =>
		`<figure><img src="${name}.svg" width="144" height="144"><img src="${name}.svg" width="72" height="72"><figcaption>${name}</figcaption></figure>`,
);
writeFileSync(
	join(out, "sheet.html"),
	`<!doctype html><meta charset="utf-8"><body style="margin:0;padding:20px;background:#000;color:#D6CBEA;font:14px Segoe UI;display:grid;grid-template-columns:repeat(4,232px);gap:20px">` +
		`<style>figure{margin:0}figure img{vertical-align:top;margin-right:12px}</style>${cells.join("")}`,
);
console.log(resolve(out, "sheet.html"));
