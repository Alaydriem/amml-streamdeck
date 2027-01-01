// Fills the status line, which each settings page has.
// In line with its label, which is in the middle of a 28 px row.
document.getElementById("status").style.cssText = "display: block; padding-top: 6px";
const { streamDeckClient } = SDPIComponents;
streamDeckClient.sendToPropertyInspector.subscribe(({ payload }) => {
	if (payload?.event === "getStatus") document.getElementById("status").textContent = payload.text;
});
streamDeckClient.send("sendToPlugin", { event: "getStatus" });
