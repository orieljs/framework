import { template as _$template } from "solid-js/web";
import { delegateEvents as _$delegateEvents } from "solid-js/web";
import { setAttribute as _$setAttribute } from "solid-js/web";
import { getNextElement as _$getNextElement } from "solid-js/web";
import { runHydrationEvents as _$runHydrationEvents } from "solid-js/web";
import { getNextMarker as _$getNextMarker } from "solid-js/web";
import { insert as _$insert } from "solid-js/web";
import { setProperty as _$setProperty } from "solid-js/web";
import { effect as _$effect } from "solid-js/web";
import { use as _$use } from "solid-js/web";
import { createComponent as _$createComponent } from "solid-js/web";
var _tmpl$ = /*#__PURE__*/ _$template(`<form class="grid gap-5"><div class=field><label class=label for=email>Email address</label><input class=input id=email name=email type=email autocomplete=email placeholder=email@example.com required autofocus><!$><!/></div><div class=field><div class="flex items-center"><label class=label for=password>Password</label><!$><!/></div><input class=input id=password name=password type=password autocomplete=current-password placeholder=Password required><!$><!/></div><div class="flex items-center gap-2.5"><input id=remember name=remember type=checkbox class=checkbox><label class="text-sm text-body"for=remember>Remember me</label></div><button type=submit class="btn w-full">Log in</button><p class="text-center text-sm text-muted">New here? <!$><!/>`);
import { Head, Link, route, useForm } from "@orieljs/inertia-solid";
import { onMount, Show } from "solid-js";
import InputError from "@/components/InputError";
import AuthLayout from "@/layouts/AuthLayout";
export default function Login(props) {
	let emailInput;
	onMount(() => emailInput.focus());
	const form = useForm({
		email: "",
		password: "",
		remember: false
	});
	const submit = (event) => {
		event.preventDefault();
		form.post(route("login"), { onFinish: () => form.reset("password") });
	};
	return _$createComponent(AuthLayout, {
		title: "Log in to your account",
		description: "Enter your email and password below to log in",
		get status() {
			return props.status;
		},
		get children() {
			return [_$createComponent(Head, { title: "Log in" }), (() => {
				var _el$ = _$getNextElement(_tmpl$), _el$2 = _el$.firstChild, _el$3 = _el$2.firstChild, _el$4 = _el$3.nextSibling, _el$5 = _el$4.nextSibling, [_el$6, _co$] = _$getNextMarker(_el$5.nextSibling), _el$7 = _el$2.nextSibling, _el$8 = _el$7.firstChild, _el$9 = _el$8.firstChild, _el$0 = _el$9.nextSibling, [_el$1, _co$2] = _$getNextMarker(_el$0.nextSibling), _el$10 = _el$8.nextSibling, _el$11 = _el$10.nextSibling, [_el$12, _co$3] = _$getNextMarker(_el$11.nextSibling), _el$13 = _el$7.nextSibling, _el$14 = _el$13.firstChild, _el$15 = _el$13.nextSibling, _el$16 = _el$15.nextSibling, _el$17 = _el$16.firstChild, _el$19 = _el$17.nextSibling, [_el$20, _co$4] = _$getNextMarker(_el$19.nextSibling);
				_el$.addEventListener("submit", submit);
				_el$4.$$input = (event) => form.setData("email", event.currentTarget.value);
				var _ref$ = emailInput;
				typeof _ref$ === "function" ? _$use(_ref$, _el$4) : emailInput = _el$4;
				_$insert(_el$2, _$createComponent(InputError, {
					id: "email-error",
					get message() {
						return form.errors.email;
					}
				}), _el$6, _co$);
				_$insert(_el$8, _$createComponent(Show, {
					get when() {
						return props.canResetPassword;
					},
					get children() {
						return _$createComponent(Link, {
							"class": "link ml-auto",
							get href() {
								return route("password.request");
							},
							children: "Forgot password?"
						});
					}
				}), _el$1, _co$2);
				_el$10.$$input = (event) => form.setData("password", event.currentTarget.value);
				_$insert(_el$7, _$createComponent(InputError, {
					id: "password-error",
					get message() {
						return form.errors.password;
					}
				}), _el$12, _co$3);
				_el$14.addEventListener("change", (event) => form.setData("remember", event.currentTarget.checked));
				_$insert(_el$16, _$createComponent(Link, {
					"class": "link",
					get href() {
						return route("register");
					},
					children: "Create an account"
				}), _el$20, _co$4);
				_$effect((_p$) => {
					var _v$ = form.errors.email ? "true" : undefined, _v$2 = form.errors.email ? "email-error" : undefined, _v$3 = form.errors.password ? "true" : undefined, _v$4 = form.errors.password ? "password-error" : undefined, _v$5 = form.processing;
					_v$ !== _p$.e && _$setAttribute(_el$4, "aria-invalid", _p$.e = _v$);
					_v$2 !== _p$.t && _$setAttribute(_el$4, "aria-describedby", _p$.t = _v$2);
					_v$3 !== _p$.a && _$setAttribute(_el$10, "aria-invalid", _p$.a = _v$3);
					_v$4 !== _p$.o && _$setAttribute(_el$10, "aria-describedby", _p$.o = _v$4);
					_v$5 !== _p$.i && _$setProperty(_el$15, "disabled", _p$.i = _v$5);
					return _p$;
				}, {
					e: undefined,
					t: undefined,
					a: undefined,
					o: undefined,
					i: undefined
				});
				_$effect(() => _$setProperty(_el$4, "value", form.data.email));
				_$effect(() => _$setProperty(_el$10, "value", form.data.password));
				_$effect(() => _$setProperty(_el$14, "checked", form.data.remember));
				_$runHydrationEvents();
				return _el$;
			})()];
		}
	});
}
_$delegateEvents(["input"]);
