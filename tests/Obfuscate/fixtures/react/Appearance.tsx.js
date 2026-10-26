import AppearanceSwitch from "@/components/AppearanceSwitch";
import { useAppearance } from "@/hooks/useAppearance";
import AppLayout from "@/layouts/AppLayout";
import SettingsLayout from "@/layouts/SettingsLayout";
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
const previews = [
	{
		value: "light",
		label: "Light"
	},
	{
		value: "dark",
		label: "Dark"
	},
	{
		value: "system",
		label: "System"
	}
];
export default function Appearance() {
	const [appearance, setAppearance] = useAppearance();
	return /* @__PURE__ */ _jsx(AppLayout, {
		title: "Appearance settings",
		children: /* @__PURE__ */ _jsx(SettingsLayout, { children: /* @__PURE__ */ _jsxs("section", {
			className: "card section",
			children: [/* @__PURE__ */ _jsxs("div", {
				className: "grid content-start gap-1",
				children: [/* @__PURE__ */ _jsx("h2", {
					className: "section-title",
					children: "Appearance settings"
				}), /* @__PURE__ */ _jsx("p", {
					className: "description",
					children: "Update your account's appearance settings"
				})]
			}), /* @__PURE__ */ _jsxs("div", {
				className: "form",
				children: [/* @__PURE__ */ _jsx(AppearanceSwitch, {}), /* @__PURE__ */ _jsx("div", {
					className: "previews",
					"aria-hidden": "true",
					children: previews.map(({ value, label }) => /* @__PURE__ */ _jsxs("button", {
						type: "button",
						tabIndex: -1,
						className: "preview",
						"data-current": appearance === value ? "" : undefined,
						onClick: () => setAppearance(value),
						children: [/* @__PURE__ */ _jsx("span", { className: `preview-swatch preview-${value}` }), label]
					}, value))
				})]
			})]
		}) })
	});
}
