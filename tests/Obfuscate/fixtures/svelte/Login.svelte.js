import 'svelte/internal/disclose-version';
import * as $ from 'svelte/internal/client';
import { Link, route, useForm } from '@orieljs/inertia-svelte';
import AppHead from '@/components/AppHead.svelte';
import InputError from '@/components/InputError.svelte';
import AuthLayout from '@/layouts/AuthLayout.svelte';

var root = $.from_html(`<form class="grid gap-5"><div class="field"><label class="label" for="email">Email address</label> <input class="input" id="email" name="email" type="email" autocomplete="email" placeholder="email@example.com" required=""/> <!></div> <div class="field"><div class="flex items-center"><label class="label" for="password">Password</label> <!></div> <input class="input" id="password" name="password" type="password" autocomplete="current-password" placeholder="Password" required=""/> <!></div> <div class="flex items-center gap-2.5"><input id="remember" name="remember" type="checkbox" class="checkbox"/> <label class="text-sm text-body" for="remember">Remember me</label></div> <button type="submit" class="btn w-full">Log in</button> <p class="text-center text-sm text-muted">New here? <!></p></form>`);
var root_1 = $.from_html(`<!> <!>`, 1);

export default function Login($$anchor, $$props) {
	$.push($$props, true);

	const form = useForm({ email: '', password: '', remember: false });

	function submit(event) {
		event.preventDefault();
		form.post(route('login'), { onFinish: () => form.reset('password') });
	}

	var fragment = root_1();
	var node = $.first_child(fragment);

	AppHead(node, { title: 'Log in' });

	var node_1 = $.sibling(node, 2);

	AuthLayout(node_1, {
		title: 'Log in to your account',
		description: 'Enter your email and password below to log in',
		get status() {
			return $$props.status;
		},

		children: ($$anchor, $$slotProps) => {
			var form_1 = root();
			var div = $.child(form_1);
			var input = $.sibling($.child(div), 2);

			$.remove_input_defaults(input);
			$.autofocus(input, true);

			var node_2 = $.sibling(input, 2);

			InputError(node_2, {
				id: 'email-error',
				get message() {
					return form.errors.email;
				}
			});

			$.reset(div);

			var div_1 = $.sibling(div, 2);
			var div_2 = $.child(div_1);
			var node_3 = $.sibling($.child(div_2), 2);

			{
				var consequent = ($$anchor) => {
					{
						let $0 = $.derived(() => route('password.request'));

						Link($$anchor, {
							class: 'link ml-auto',
							get href() {
								return $.get($0);
							},

							children: ($$anchor, $$slotProps) => {
								$.next();

								var text = $.text('Forgot password?');

								$.append($$anchor, text);
							},
							$$slots: { default: true }
						});
					}
				};

				$.if(node_3, ($$render) => {
					if ($$props.canResetPassword) $$render(consequent);
				});
			}

			$.reset(div_2);

			var input_1 = $.sibling(div_2, 2);

			$.remove_input_defaults(input_1);

			var node_4 = $.sibling(input_1, 2);

			InputError(node_4, {
				id: 'password-error',
				get message() {
					return form.errors.password;
				}
			});

			$.reset(div_1);

			var div_3 = $.sibling(div_1, 2);
			var input_2 = $.child(div_3);

			$.remove_input_defaults(input_2);
			$.next(2);
			$.reset(div_3);

			var button = $.sibling(div_3, 2);
			var p = $.sibling(button, 2);
			var node_5 = $.sibling($.child(p));

			{
				let $0 = $.derived(() => route('register'));

				Link(node_5, {
					class: 'link',
					get href() {
						return $.get($0);
					},

					children: ($$anchor, $$slotProps) => {
						$.next();

						var text_1 = $.text('Create an account');

						$.append($$anchor, text_1);
					},
					$$slots: { default: true }
				});
			}

			$.reset(p);
			$.reset(form_1);

			$.template_effect(() => {
				$.set_attribute(input, 'aria-invalid', form.errors.email ? 'true' : undefined);
				$.set_attribute(input, 'aria-describedby', form.errors.email ? 'email-error' : undefined);
				$.set_attribute(input_1, 'aria-invalid', form.errors.password ? 'true' : undefined);
				$.set_attribute(input_1, 'aria-describedby', form.errors.password ? 'password-error' : undefined);
				button.disabled = form.processing;
			});

			$.event('submit', form_1, submit);
			$.bind_value(input, () => form.email, ($$value) => form.email = $$value);
			$.bind_value(input_1, () => form.password, ($$value) => form.password = $$value);
			$.bind_checked(input_2, () => form.remember, ($$value) => form.remember = $$value);
			$.append($$anchor, form_1);
		},
		$$slots: { default: true }
	});

	$.append($$anchor, fragment);
	$.pop();
}