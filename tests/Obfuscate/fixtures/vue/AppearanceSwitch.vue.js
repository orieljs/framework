import { defineComponent as _defineComponent } from "vue";
import { renderList as _renderList, Fragment as _Fragment, openBlock as _openBlock, createElementBlock as _createElementBlock, unref as _unref, createBlock as _createBlock, toDisplayString as _toDisplayString, createTextVNode as _createTextVNode, createElementVNode as _createElementVNode, normalizeClass as _normalizeClass } from "vue";
const _hoisted_1 = ["aria-label"];
const _hoisted_2 = [
	"aria-pressed",
	"aria-label",
	"title",
	"onClick"
];
import Icon from "@/components/Icon.vue";
import { useAppearance } from "@/composables/useAppearance";
export default /*@__PURE__*/ _defineComponent({
	__name: "AppearanceSwitch",
	props: { icons: { type: Boolean } },
	setup(__props) {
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
		const { appearance, setAppearance } = useAppearance();
		return (_ctx, _cache) => {
			return _openBlock(), _createElementBlock("div", {
				class: _normalizeClass(__props.icons ? "seg seg-icons" : "seg"),
				role: "group",
				"aria-label": __props.icons ? "Theme" : "Appearance"
			}, [(_openBlock(), _createElementBlock(_Fragment, null, _renderList(choices, (choice) => {
				return _createElementVNode("button", {
					key: choice.value,
					type: "button",
					"aria-pressed": _unref(appearance) === choice.value,
					"aria-label": __props.icons ? `${choice.label} theme` : undefined,
					title: __props.icons ? choice.label : undefined,
					onClick: ($event) => _unref(setAppearance)(choice.value)
				}, [__props.icons ? (_openBlock(), _createBlock(Icon, {
					key: 0,
					name: choice.icon
				}, null, 8, ["name"])) : (_openBlock(), _createElementBlock(_Fragment, { key: 1 }, [_createTextVNode(_toDisplayString(choice.label), 1)], 64))], 8, _hoisted_2);
			}), 64))], 10, _hoisted_1);
		};
	}
});
