export const APPEARANCES = [
	"light",
	"dark",
	"system"
];
const NAME = "appearance";
const listeners = new Set();
let following = false;
const parse = (value) => APPEARANCES.find((appearance) => appearance === value);
const systemIsDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
function cookie() {
	const pair = document.cookie.split("; ").find((entry) => entry.startsWith(`${NAME}=`));
	return parse(pair?.slice(NAME.length + 1));
}
function stored() {
	try {
		return parse(localStorage.getItem(NAME));
	} catch {
		return undefined;
	}
}
function setCookie(appearance) {
	document.cookie = `${NAME}=${appearance}; path=/; max-age=31536000; SameSite=Lax`;
}
function remember(appearance) {
	setCookie(appearance);
	try {
		localStorage.setItem(NAME, appearance);
	} catch {}
}
/** The appearance this browser holds: the cookie, else localStorage, else System. */
export function getAppearance() {
	return cookie() ?? stored() ?? "system";
}
/** Sets `dark` on <html> for Dark, and for System while the system is dark. */
export function applyAppearance(appearance) {
	document.documentElement.classList.toggle("dark", appearance === "dark" || appearance === "system" && systemIsDark());
}
/** Remembers the choice for a year, applies it, and tells every switch on the page. */
export function setAppearance(appearance) {
	remember(appearance);
	applyAppearance(appearance);
	for (const listener of listeners) listener(appearance);
}
/** Calls `listener` after each change; returns the function that stops it (a store's subscribe). */
export function onAppearanceChange(listener) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
/**
* Once per page, from the kit's browser entry: applies the stored appearance (restoring the cookie from localStorage
* if it went missing), follows a choice made in another tab, and, while the choice is System, follows the system
* setting when it changes.
*/
export function initializeAppearance() {
	if (following) return;
	following = true;
	const saved = stored();
	if (cookie() === undefined && saved !== undefined) remember(saved);
	applyAppearance(getAppearance());
	window.addEventListener("storage", (event) => {
		const appearance = event.key === NAME ? parse(event.newValue) : undefined;
		if (appearance === undefined) return;
		setCookie(appearance);
		applyAppearance(appearance);
		for (const listener of listeners) listener(appearance);
	});
	window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
		if (getAppearance() === "system") applyAppearance("system");
	});
}
