import { defineComponent as _defineComponent } from "vue";
import { unref as _unref, createVNode as _createVNode, createElementVNode as _createElementVNode, vModelText as _vModelText, resolveDirective as _resolveDirective, withDirectives as _withDirectives, createTextVNode as _createTextVNode, withCtx as _withCtx, openBlock as _openBlock, createBlock as _createBlock, createCommentVNode as _createCommentVNode, vModelCheckbox as _vModelCheckbox, withModifiers as _withModifiers } from "vue";
const _hoisted_1 = { class: "field" };
const _hoisted_2 = ["aria-invalid", "aria-describedby"];
const _hoisted_3 = { class: "field" };
const _hoisted_4 = { class: "flex items-center" };
const _hoisted_5 = ["aria-invalid", "aria-describedby"];
const _hoisted_6 = { class: "flex items-center gap-2.5" };
const _hoisted_7 = ["disabled"];
const _hoisted_8 = { class: "text-center text-sm text-muted" };
import { Head, Link, route, useForm, usePage } from "@orieljs/inertia-vue";
import InputError from "@/components/InputError.vue";
import AuthLayout from "@/layouts/AuthLayout.vue";
export default /*@__PURE__*/ _defineComponent({
	__name: "Login",
	setup(__props) {
		const page = usePage();
		const form = useForm({
			email: "",
			password: "",
			remember: false
		});
		const submit = () => {
			form.post(route("login"), { onFinish: () => form.reset("password") });
		};
		return (_ctx, _cache) => {
			const _directive_focus = _resolveDirective("focus");
			return _openBlock(), _createBlock(AuthLayout, {
				title: "Log in to your account",
				description: "Enter your email and password below to log in",
				status: _unref(page).props.status
			}, {
				default: _withCtx(() => [_createVNode(_unref(Head), { title: "Log in" }), _createElementVNode("form", {
					class: "grid gap-5",
					onSubmit: _withModifiers(submit, ["prevent"])
				}, [
					_createElementVNode("div", _hoisted_1, [
						_cache[3] || (_cache[3] = _createElementVNode("label", {
							class: "label",
							for: "email"
						}, "Email address", -1)),
						_withDirectives(_createElementVNode("input", {
							id: "email",
							"onUpdate:modelValue": _cache[0] || (_cache[0] = ($event) => _unref(form).email = $event),
							class: "input",
							name: "email",
							type: "email",
							autocomplete: "email",
							placeholder: "email@example.com",
							required: "",
							autofocus: "",
							"aria-invalid": _unref(form).errors.email ? "true" : undefined,
							"aria-describedby": _unref(form).errors.email ? "email-error" : undefined
						}, null, 8, _hoisted_2), [[_vModelText, _unref(form).email], [_directive_focus]]),
						_createVNode(InputError, {
							id: "email-error",
							message: _unref(form).errors.email
						}, null, 8, ["message"])
					]),
					_createElementVNode("div", _hoisted_3, [
						_createElementVNode("div", _hoisted_4, [_cache[5] || (_cache[5] = _createElementVNode("label", {
							class: "label",
							for: "password"
						}, "Password", -1)), _unref(page).props.canResetPassword ? (_openBlock(), _createBlock(_unref(Link), {
							key: 0,
							class: "link ml-auto",
							href: _unref(route)("password.request")
						}, {
							default: _withCtx(() => [..._cache[4] || (_cache[4] = [_createTextVNode("Forgot password?", -1)])]),
							_: 1
						}, 8, ["href"])) : _createCommentVNode("", true)]),
						_withDirectives(_createElementVNode("input", {
							id: "password",
							"onUpdate:modelValue": _cache[1] || (_cache[1] = ($event) => _unref(form).password = $event),
							class: "input",
							name: "password",
							type: "password",
							autocomplete: "current-password",
							placeholder: "Password",
							required: "",
							"aria-invalid": _unref(form).errors.password ? "true" : undefined,
							"aria-describedby": _unref(form).errors.password ? "password-error" : undefined
						}, null, 8, _hoisted_5), [[_vModelText, _unref(form).password]]),
						_createVNode(InputError, {
							id: "password-error",
							message: _unref(form).errors.password
						}, null, 8, ["message"])
					]),
					_createElementVNode("div", _hoisted_6, [_withDirectives(_createElementVNode("input", {
						id: "remember",
						"onUpdate:modelValue": _cache[2] || (_cache[2] = ($event) => _unref(form).remember = $event),
						name: "remember",
						type: "checkbox",
						class: "checkbox"
					}, null, 512), [[_vModelCheckbox, _unref(form).remember]]), _cache[6] || (_cache[6] = _createElementVNode("label", {
						class: "text-sm text-body",
						for: "remember"
					}, "Remember me", -1))]),
					_createElementVNode("button", {
						type: "submit",
						class: "btn w-full",
						disabled: _unref(form).processing
					}, "Log in", 8, _hoisted_7),
					_createElementVNode("p", _hoisted_8, [_cache[8] || (_cache[8] = _createTextVNode("New here? ", -1)), _createVNode(_unref(Link), {
						class: "link",
						href: _unref(route)("register")
					}, {
						default: _withCtx(() => [..._cache[7] || (_cache[7] = [_createTextVNode("Create an account", -1)])]),
						_: 1
					}, 8, ["href"])])
				], 32)]),
				_: 1
			}, 8, ["status"]);
		};
	}
});
