import 'svelte/internal/disclose-version';
import 'svelte/internal/flags/legacy';
import * as $ from 'svelte/internal/client';
import AppearanceSwitch from '@/components/AppearanceSwitch.svelte';
import HeadingSmall from '@/components/HeadingSmall.svelte';
import AppLayout from '@/layouts/AppLayout.svelte';
import SettingsLayout from '@/layouts/SettingsLayout.svelte';
import { useAppearance } from '@/lib/appearance.svelte';

var root = $.from_html(`<button type="button" tabindex="-1" class="preview"><span></span> </button>`);
var root_1 = $.from_html(`<section class="card section"><!> <div class="form"><!> <div class="previews" aria-hidden="true"></div></div></section>`);

export default function Appearance($$anchor, $$props) {
	$.push($$props, false);

	const previews = [
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' },
		{ value: 'system', label: 'System' }
	];

	const appearance = useAppearance();

	$.init();

	AppLayout($$anchor, {
		title: 'Appearance settings',
		children: ($$anchor, $$slotProps) => {
			SettingsLayout($$anchor, {
				children: ($$anchor, $$slotProps) => {
					var section = root_1();
					var node = $.child(section);

					HeadingSmall(node, {
						title: 'Appearance settings',
						description: 'Update your account\'s appearance settings'
					});

					var div = $.sibling(node, 2);
					var node_1 = $.child(div);

					AppearanceSwitch(node_1, {});

					var div_1 = $.sibling(node_1, 2);

					$.each(div_1, 5, () => previews, ({ value, label }) => value, ($$anchor, $$item) => {
						let value = () => $.get($$item).value;
						let label = () => $.get($$item).label;
						var button = root();
						var span = $.child(button);
						var text = $.sibling(span, 1, true);

						$.reset(button);

						$.template_effect(() => {
							$.set_attribute(button, 'data-current', appearance.current === value() ? '' : undefined);
							$.set_class(span, 1, `preview-swatch preview-${value() ?? ''}`);
							$.set_text(text, label());
						});

						$.delegated('click', button, () => appearance.set(value()));
						$.append($$anchor, button);
					});

					$.reset(div_1);
					$.reset(div);
					$.reset(section);
					$.append($$anchor, section);
				},
				$$slots: { default: true }
			});
		},
		$$slots: { default: true }
	});

	$.pop();
}

$.delegate(['click']);