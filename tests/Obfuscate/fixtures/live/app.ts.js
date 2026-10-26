import { Live } from "@orieljs/live-client";
import { applyAppearance, getAppearance, initializeAppearance, onAppearanceChange, setAppearance } from "./appearance";
import { setTestsRun, testsRun } from "./checklist";
import { initializeMenus } from "./menus";
initializeAppearance();
initializeMenus();
/** Every Light / Dark / System switch and preview on the page shows the current choice. */
function showAppearance(appearance) {
	for (const element of document.querySelectorAll("[data-appearance]")) {
		const current = element.dataset.appearance === appearance;
		if (element.hasAttribute("aria-pressed")) element.setAttribute("aria-pressed", String(current));
		else element.toggleAttribute("data-current", current);
	}
}
/** The dashboard's manual tick ("Run the tests", kept in the browser) and the count it adds to. */
function showChecklist() {
	const box = document.querySelector("#step-tests");
	if (box === null) return;
	box.checked = testsRun();
	box.closest(".step")?.toggleAttribute("data-done", box.checked);
	const steps = document.querySelectorAll(".step");
	const done = document.querySelectorAll(".step[data-done]").length;
	const progress = document.querySelector(".progress");
	if (progress !== null) progress.value = done;
	const line = document.querySelector("[data-steps]");
	if (line !== null) line.textContent = `${done} of ${steps.length} steps done. Each one ticks itself off.`;
}
/**
* A command's Copy button: copies it, then says "Copied" for two seconds, on the button and in the polite live region
* after it (screen readers announce that one). Where the browser offers no clipboard (plain http) or refuses the
* write, it stays on "Copy".
*/
async function copy(button) {
	const copied = await navigator.clipboard?.writeText(button.dataset.copy ?? "").then(() => true, () => false);
	if (copied !== true) return;
	const label = button.querySelector(".copy-label");
	const region = button.nextElementSibling?.matches("[aria-live]") ? button.nextElementSibling : null;
	if (label !== null) label.textContent = "Copied";
	if (region !== null) region.textContent = "Copied";
	setTimeout(() => {
		if (label !== null) label.textContent = "Copy";
		if (region !== null) region.textContent = "";
	}, 2e3);
}
document.addEventListener("click", (event) => {
	const target = event.target instanceof Element ? event.target : null;
	const choice = target?.closest("[data-appearance]");
	if (choice) setAppearance(choice.dataset.appearance);
	const command = target?.closest("[data-copy]");
	if (command) void copy(command);
});
document.addEventListener("change", (event) => {
	if (!(event.target instanceof HTMLInputElement) || event.target.id !== "step-tests") return;
	setTestsRun(event.target.checked);
	showChecklist();
});
onAppearanceChange(showAppearance);
window.addEventListener("live:navigated", () => {
	applyAppearance(getAppearance());
	showAppearance(getAppearance());
	showChecklist();
});
showAppearance(getAppearance());
showChecklist();
Live.start();
