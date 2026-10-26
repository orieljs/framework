import { Head, route, useForm } from "@orieljs/inertia-react";
import Field from "@/components/Field";
import TextLink from "@/components/TextLink";
import AuthLayout from "@/layouts/AuthLayout";
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export default function Login({ status, canResetPassword }) {
	const { data, setData, post, processing, errors, reset } = useForm({
		email: "",
		password: "",
		remember: false
	});
	const submit = (event) => {
		event.preventDefault();
		post(route("login"), { onFinish: () => reset("password") });
	};
	return /* @__PURE__ */ _jsxs(AuthLayout, {
		title: "Log in to your account",
		description: "Enter your email and password below to log in",
		status,
		children: [/* @__PURE__ */ _jsx(Head, { title: "Log in" }), /* @__PURE__ */ _jsxs("form", {
			className: "grid gap-5",
			onSubmit: submit,
			children: [
				/* @__PURE__ */ _jsx(Field, {
					id: "email",
					label: "Email address",
					type: "email",
					autoComplete: "email",
					placeholder: "email@example.com",
					required: true,
					autoFocus: true,
					value: data.email,
					onChange: (event) => setData("email", event.target.value),
					error: errors.email
				}),
				/* @__PURE__ */ _jsx(Field, {
					id: "password",
					label: "Password",
					aside: canResetPassword ? /* @__PURE__ */ _jsx(TextLink, {
						href: route("password.request"),
						className: "ml-auto",
						children: "Forgot password?"
					}) : null,
					type: "password",
					autoComplete: "current-password",
					placeholder: "Password",
					required: true,
					value: data.password,
					onChange: (event) => setData("password", event.target.value),
					error: errors.password
				}),
				/* @__PURE__ */ _jsxs("div", {
					className: "flex items-center gap-2.5",
					children: [/* @__PURE__ */ _jsx("input", {
						id: "remember",
						name: "remember",
						type: "checkbox",
						className: "checkbox",
						checked: data.remember,
						onChange: (event) => setData("remember", event.target.checked)
					}), /* @__PURE__ */ _jsx("label", {
						className: "text-sm text-body",
						htmlFor: "remember",
						children: "Remember me"
					})]
				}),
				/* @__PURE__ */ _jsx("button", {
					type: "submit",
					className: "btn w-full",
					disabled: processing,
					children: "Log in"
				}),
				/* @__PURE__ */ _jsxs("p", {
					className: "text-center text-sm text-muted",
					children: ["New here? ", /* @__PURE__ */ _jsx(TextLink, {
						href: route("register"),
						children: "Create an account"
					})]
				})
			]
		})]
	});
}
