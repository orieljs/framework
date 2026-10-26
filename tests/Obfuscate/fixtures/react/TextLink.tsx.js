import { Link } from "@orieljs/inertia-react";
import { jsx as _jsx } from "react/jsx-runtime";
/** An inline link inside text ("Sign up", "Forgot password?"): an Inertia visit, styled as .link. */
export default function TextLink({ className, ...props }) {
	return /* @__PURE__ */ _jsx(Link, {
		className: className ? `link ${className}` : "link",
		...props
	});
}
