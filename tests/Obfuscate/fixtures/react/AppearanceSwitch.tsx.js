import Icon from "@/components/Icon";
import { useAppearance } from "@/hooks/useAppearance";
import { jsx as _jsx } from "react/jsx-runtime";
const choices = [
	{
		value: "light",
		label: "Light",
		icon: "sun"
	},
	{
		value: "dark",
		label: "Dark",
		icon: "moon"
	},
	{
		value: "system",
		label: "System",
		icon: "monitor"
	}
];
/**
* The Light / Dark / System switch: icons in the top bar (named "Light theme", ...), words on Settings → Appearance.
* The current choice is the pressed button.
*/
export default function AppearanceSwitch({ icons = false }) {
	const [appearance, setAppearance] = useAppearance();
	return /* @__PURE__ */ _jsx("div", {
		className: icons ? "seg seg-icons" : "seg",
		role: "group",
		"aria-label": icons ? "Theme" : "Appearance",
		children: choices.map(({ value, label, icon }) => /* @__PURE__ */ _jsx("button", {
			type: "button",
			"aria-pressed": appearance === value,
			"aria-label": icons ? `${label} theme` : undefined,
			title: icons ? label : undefined,
			onClick: () => setAppearance(value),
			children: icons ? /* @__PURE__ */ _jsx(Icon, { name: icon }) : label
		}, value))
	});
}
