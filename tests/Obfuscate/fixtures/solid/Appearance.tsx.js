import { template as _$template } from "solid-js/web";
import { delegateEvents as _$delegateEvents } from "solid-js/web";
import { className as _$className } from "solid-js/web";
import { setAttribute as _$setAttribute } from "solid-js/web";
import { effect as _$effect } from "solid-js/web";
import { runHydrationEvents as _$runHydrationEvents } from "solid-js/web";
import { getNextElement as _$getNextElement } from "solid-js/web";
import { getNextMarker as _$getNextMarker } from "solid-js/web";
import { insert as _$insert } from "solid-js/web";
import { createComponent as _$createComponent } from "solid-js/web";
var _tmpl$ = /*#__PURE__*/ _$template(`<section class="card section"><!$><!/><div class=form><!$><!/><div class=previews aria-hidden=true>`), _tmpl$2 = /*#__PURE__*/ _$template(`<button type=button tabindex=-1 class=preview><span></span><!$><!/>`);
import { For } from "solid-js";
import AppearanceSwitch from "@/components/AppearanceSwitch";
import HeadingSmall from "@/components/HeadingSmall";
import AppLayout, { PageTitle } from "@/layouts/AppLayout";
import SettingsLayout from "@/layouts/SettingsLayout";
import { useAppearance } from "@/lib/appearance";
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
	return [_$createComponent(PageTitle, { title: "Appearance settings" }), (() => {
		var _el$ = _$getNextElement(_tmpl$), _el$6 = _el$.firstChild, [_el$7, _co$2] = _$getNextMarker(_el$6.nextSibling), _el$2 = _el$7.nextSibling, _el$4 = _el$2.firstChild, [_el$5, _co$] = _$getNextMarker(_el$4.nextSibling), _el$3 = _el$5.nextSibling;
		_$insert(_el$, _$createComponent(HeadingSmall, {
			title: "Appearance settings",
			description: "Update your account's appearance settings"
		}), _el$7, _co$2);
		_$insert(_el$2, _$createComponent(AppearanceSwitch, {}), _el$5, _co$);
		_$insert(_el$3, _$createComponent(For, {
			each: previews,
			children: (preview) => (() => {
				var _el$8 = _$getNextElement(_tmpl$2), _el$9 = _el$8.firstChild, _el$0 = _el$9.nextSibling, [_el$1, _co$3] = _$getNextMarker(_el$0.nextSibling);
				_el$8.$$click = () => setAppearance(preview.value);
				_$insert(_el$8, () => preview.label, _el$1, _co$3);
				_$effect((_p$) => {
					var _v$ = appearance() === preview.value ? "" : undefined, _v$2 = `preview-swatch preview-${preview.value}`;
					_v$ !== _p$.e && _$setAttribute(_el$8, "data-current", _p$.e = _v$);
					_v$2 !== _p$.t && _$className(_el$9, _p$.t = _v$2);
					return _p$;
				}, {
					e: undefined,
					t: undefined
				});
				_$runHydrationEvents();
				return _el$8;
			})()
		}));
		return _el$;
	})()];
}
Appearance.layout = [AppLayout, SettingsLayout];
_$delegateEvents(["click"]);
