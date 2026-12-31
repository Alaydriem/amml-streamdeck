export const RECORD = { id: "record", label: "Record", kind: "toggle", icon: "<svg id='r'/>", icon_on: "<svg id='r-on'/>", accent: "#FF8266" };

export function group(modId: string, controls: unknown[] = [RECORD]) {
	return { mod_id: modId, name: modId, icon_png: "cG5n", controls };
}

export function catalog(...instances: { id: string; groups: unknown[] }[]) {
	return { type: "catalog", instances };
}

export function state(instance: string, ...states: unknown[]) {
	return { type: "state", instance, states };
}
