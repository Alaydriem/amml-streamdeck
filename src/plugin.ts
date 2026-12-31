import { homedir } from "node:os";
import { join } from "node:path";
import streamDeck from "@elgato/streamdeck";
import { ControlAction } from "./control-action";
import { ControlStore } from "./control-store";
import { HubClient } from "./hub-client";
import { IconCache } from "./icon-cache";
import { parsePairing, type Pairing } from "./pairing";

type GlobalSettings = { pairing?: string };

const log = (line: string) => streamDeck.logger.warn(line);

// Outside the plugin folder, so an update of the plugin keeps the looks.
const cachePath = join(
	process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"),
	"com.alaydriem.amml.streamdeck",
	"icons.json",
);

// The socket fails again every few seconds while the hub is away, so it logs at debug.
const client = new HubClient({ log: (line) => streamDeck.logger.debug(line) });
const store = new ControlStore(client, new IconCache(cachePath, log));
let pairing: Pairing | undefined;

const action = new ControlAction({
	client,
	store,
	launcherPath: () => pairing?.launcher,
	sendToPage: (payload) => streamDeck.ui.sendToPropertyInspector(payload),
	log,
});
streamDeck.actions.registerAction(action);

function pair(settings: GlobalSettings): void {
	pairing = parsePairing(settings.pairing);
	if (settings.pairing && !pairing) log("the pairing text is not valid");
	client.setPairing(pairing);
	action.pairingChanged();
}

streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((ev) => pair(ev.settings));
await streamDeck.connect();
pair(await streamDeck.settings.getGlobalSettings<GlobalSettings>());
