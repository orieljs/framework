import 'svelte/internal/disclose-version';
import * as $ from 'svelte/internal/client';
import Icon from '@/components/Icon.svelte';
import { useAppearance } from '@/lib/appearance.svelte';

var root = $.from_html(`<button type="button"><!></button>`);
var root_1 = $.from_html(`<div role="group"></div>`);

export default function AppearanceSwitch($$anchor, $$props) {
	$.push($$props, true);

	// The Light / Dark / System switch: icons in the top bar (named "Light theme", ...), words on Settings → Appearance.
	// The current choice is the pressed button.
	let icons = $.prop($$props, 'icons', 3, false);

	const choices = [
		{ value: 'light', label: 'Light', icon: 'sun' },
		{ value: 'dark', label: 'Dark', icon: 'moon' },
		{ value: 'system', label: 'System', icon: 'monitor' }
	];

	const appearance = useAppearance();
	var div = root_1();

	$.each(div, 21, () => choices, ({ value, label, icon }) => value, ($$anchor, $$item) => {
		let value = () => $.get($$item).value;
		let label = () => $.get($$item).label;
		let icon = () => $.get($$item).icon;
		var button = root();
		var node = $.child(button);

		{
			var consequent = ($$anchor) => {
				Icon($$anchor, {
					get name() {
						return icon();
					}
				});
			};

			var alternate = ($$anchor) => {
				var text = $.text();

				$.template_effect(() => $.set_text(text, label()));
				$.append($$anchor, text);
			};

			$.if(node, ($$render) => {
				if (icons()) $$render(consequent); else $$render(alternate, -1);
			});
		}

		$.reset(button);

		$.template_effect(() => {
			$.set_attribute(button, 'aria-pressed', appearance.current === value());
			$.set_attribute(button, 'aria-label', icons() ? `${label()} theme` : undefined);
			$.set_attribute(button, 'title', icons() ? label() : undefined);
		});

		$.delegated('click', button, () => appearance.set(value()));
		$.append($$anchor, button);
	});

	$.reset(div);

	$.template_effect(() => {
		$.set_class(div, 1, $.clsx(icons() ? 'seg seg-icons' : 'seg'));
		$.set_attribute(div, 'aria-label', icons() ? 'Theme' : 'Appearance');
	});

	$.append($$anchor, div);
	$.pop();
}

$.delegate(['click']);