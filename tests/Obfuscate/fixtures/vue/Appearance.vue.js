import { defineComponent as _defineComponent } from "vue";
import { createVNode as _createVNode, renderList as _renderList, Fragment as _Fragment, openBlock as _openBlock, createElementBlock as _createElementBlock, unref as _unref, normalizeClass as _normalizeClass, createElementVNode as _createElementVNode, toDisplayString as _toDisplayString, createTextVNode as _createTextVNode, withCtx as _withCtx, createBlock as _createBlock } from "vue";
const _hoisted_1 = { class: "card section" };
const _hoisted_2 = { class: "form" };
const _hoisted_3 = {
	class: "previews",
	"aria-hidden": "true"
};
const _hoisted_4 = ["data-current", "onClick"];
import AppearanceSwitch from "@/components/AppearanceSwitch.vue";
import HeadingSmall from "@/components/HeadingSmall.vue";
import { useAppearance } from "@/composables/useAppearance";
import AppLayout from "@/layouts/AppLayout.vue";
import SettingsLayout from "@/layouts/SettingsLayout.vue";
export default /*@__PURE__*/ _defineComponent({
	__name: "Appearance",
	setup(__props) {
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
		const { appearance, setAppearance } = useAppearance();
		return (_ctx, _cache) => {
			return _openBlock(), _createBlock(AppLayout, { title: "Appearance settings" }, {
				default: _withCtx(() => [_createVNode(SettingsLayout, null, {
					default: _withCtx(() => [_createElementVNode("section", _hoisted_1, [_createVNode(HeadingSmall, {
						title: "Appearance settings",
						description: "Update your account's appearance settings"
					}), _createElementVNode("div", _hoisted_2, [_createVNode(AppearanceSwitch), _createElementVNode("div", _hoisted_3, [(_openBlock(), _createElementBlock(_Fragment, null, _renderList(previews, (preview) => {
						return _createElementVNode("button", {
							key: preview.value,
							type: "button",
							tabindex: "-1",
							class: "preview",
							"data-current": _unref(appearance) === preview.value ? "" : undefined,
							onClick: ($event) => _unref(setAppearance)(preview.value)
						}, [_createElementVNode("span", { class: _normalizeClass(`preview-swatch preview-${preview.value}`) }, null, 2), _createTextVNode(_toDisplayString(preview.label), 1)], 8, _hoisted_4);
					}), 64))])])])]),
					_: 1
				})]),
				_: 1
			});
		};
	}
});
