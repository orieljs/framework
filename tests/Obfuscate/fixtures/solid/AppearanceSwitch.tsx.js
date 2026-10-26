import { template as _$template } from "solid-js/web";
import { delegateEvents as _$delegateEvents } from "solid-js/web";
import { runHydrationEvents as _$runHydrationEvents } from "solid-js/web";
import { memo as _$memo } from "solid-js/web";
import { setAttribute as _$setAttribute } from "solid-js/web";
import { className as _$className } from "solid-js/web";
import { effect as _$effect } from "solid-js/web";
import { getNextElement as _$getNextElement } from "solid-js/web";
import { insert as _$insert } from "solid-js/web";
import { createComponent as _$createComponent } from "solid-js/web";
var _tmpl$ = /*#__PURE__*/ _$template(`<div role=group>`), _tmpl$2 = /*#__PURE__*/ _$template(`<button type=button>`);
import { For } from "solid-js";
import Icon from "@/components/Icon";
import { useAppearance } from "@/lib/appearance";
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
export default function AppearanceSwitch(props) {
	const [appearance, setAppearance] = useAppearance();
	return (() => {
		var _el$ = _$getNextElement(_tmpl$);
		_$insert(_el$, _$createComponent(For, {
			each: choices,
			children: (choice) => (() => {
				var _el$2 = _$getNextElement(_tmpl$2);
				_el$2.$$click = () => setAppearance(choice.value);
				_$insert(_el$2, (() => {
					var _c$ = _$memo(() => !!props.icons);
					return () => _c$() ? _$createComponent(Icon, { get name() {
						return choice.icon;
					} }) : choice.label;
				})());
				_$effect((_p$) => {
					var _v$3 = appearance() === choice.value ? "true" : "false", _v$4 = props.icons ? `${choice.label} theme` : undefined, _v$5 = props.icons ? choice.label : undefined;
					_v$3 !== _p$.e && _$setAttribute(_el$2, "aria-pressed", _p$.e = _v$3);
					_v$4 !== _p$.t && _$setAttribute(_el$2, "aria-label", _p$.t = _v$4);
					_v$5 !== _p$.a && _$setAttribute(_el$2, "title", _p$.a = _v$5);
					return _p$;
				}, {
					e: undefined,
					t: undefined,
					a: undefined
				});
				_$runHydrationEvents();
				return _el$2;
			})()
		}));
		_$effect((_p$) => {
			var _v$ = props.icons ? "seg seg-icons" : "seg", _v$2 = props.icons ? "Theme" : "Appearance";
			_v$ !== _p$.e && _$className(_el$, _p$.e = _v$);
			_v$2 !== _p$.t && _$setAttribute(_el$, "aria-label", _p$.t = _v$2);
			return _p$;
		}, {
			e: undefined,
			t: undefined
		});
		return _el$;
	})();
}
_$delegateEvents(["click"]);
