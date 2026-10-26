import { afterNextRender, Component, inject, input, viewChild } from '@angular/core';
import { Link, route, useForm } from '@orieljs/inertia-angular';
import { InputError } from '@/components/InputError.component';
import { AuthLayout } from '@/layouts/AuthLayout.component';
import { PageTitleService } from '@/services/page-title.service';
import * as i0 from "@angular/core";
const _c0 = ["emailInput"];
function Login_Conditional_12_Template(rf, ctx) { if (rf & 1) {
    i0.ɵɵelementStart(0, "a", 11);
    i0.ɵɵtext(1, "Forgot password?");
    i0.ɵɵelementEnd();
} if (rf & 2) {
    const ctx_r2 = i0.ɵɵnextContext();
    i0.ɵɵproperty("href", ctx_r2.route("password.request"), i0.ɵɵsanitizeUrl);
} }
export default class Login {
    constructor() {
        this.status = input(...(ngDevMode ? [undefined, { debugName: "status" }] : /* istanbul ignore next */ []));
        this.canResetPassword = input.required(...(ngDevMode ? [{ debugName: "canResetPassword" }] : /* istanbul ignore next */ []));
        this.form = useForm({ email: '', password: '', remember: false });
        this.route = route;
        this.emailInput = viewChild.required('emailInput');
        inject(PageTitleService).set('Log in');
        // autofocus applies on a document load only: focus the field after a visit from another page too.
        afterNextRender(() => this.emailInput().nativeElement.focus());
    }
    submit(event) {
        event.preventDefault();
        this.form.post(route('login'), { onFinish: () => this.form.reset('password') });
    }
    static { this.ɵfac = function Login_Factory(__ngFactoryType__) { return new (__ngFactoryType__ || Login)(); }; }
    static { this.ɵcmp = /*@__PURE__*/ i0.ɵɵdefineComponent({ type: Login, selectors: [["login-page"]], viewQuery: function Login_Query(rf, ctx) { if (rf & 1) {
            i0.ɵɵviewQuerySignal(ctx.emailInput, _c0, 5);
        } if (rf & 2) {
            i0.ɵɵqueryAdvance();
        } }, hostAttrs: [1, "contents"], inputs: { status: [1, "status"], canResetPassword: [1, "canResetPassword"] }, decls: 27, vars: 17, consts: [["emailInput", ""], ["passwordInput", ""], ["rememberInput", ""], [3, "title", "description", "status"], [1, "grid", "gap-5", 3, "submit"], [1, "field"], ["for", "email", 1, "label"], ["id", "email", "name", "email", "type", "email", "autocomplete", "email", "placeholder", "email@example.com", "required", "", "autofocus", "", 1, "input", 3, "input", "value"], [3, "id", "message"], [1, "flex", "items-center"], ["for", "password", 1, "label"], ["oLink", "", 1, "link", "ml-auto", 3, "href"], ["id", "password", "name", "password", "type", "password", "autocomplete", "current-password", "placeholder", "Password", "required", "", 1, "input", 3, "input", "value"], [1, "flex", "items-center", "gap-2.5"], ["id", "remember", "name", "remember", "type", "checkbox", 1, "checkbox", 3, "change", "checked"], ["for", "remember", 1, "text-sm", "text-body"], ["type", "submit", 1, "btn", "w-full", 3, "disabled"], [1, "text-center", "text-sm", "text-muted"], ["oLink", "", 1, "link", 3, "href"]], template: function Login_Template(rf, ctx) { if (rf & 1) {
            const _r1 = i0.ɵɵgetCurrentView();
            i0.ɵɵelementStart(0, "auth-layout", 3)(1, "form", 4);
            i0.ɵɵlistener("submit", function Login_Template_form_submit_1_listener($event) { return ctx.submit($event); });
            i0.ɵɵelementStart(2, "div", 5)(3, "label", 6);
            i0.ɵɵtext(4, "Email address");
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(5, "input", 7, 0);
            i0.ɵɵlistener("input", function Login_Template_input_input_5_listener() { i0.ɵɵrestoreView(_r1); const emailInput_r2 = i0.ɵɵreference(6); return i0.ɵɵresetView(ctx.form.setData("email", emailInput_r2.value)); });
            i0.ɵɵelementEnd();
            i0.ɵɵelement(7, "input-error", 8);
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(8, "div", 5)(9, "div", 9)(10, "label", 10);
            i0.ɵɵtext(11, "Password");
            i0.ɵɵelementEnd();
            i0.ɵɵconditionalCreate(12, Login_Conditional_12_Template, 2, 1, "a", 11);
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(13, "input", 12, 1);
            i0.ɵɵlistener("input", function Login_Template_input_input_13_listener() { i0.ɵɵrestoreView(_r1); const passwordInput_r4 = i0.ɵɵreference(14); return i0.ɵɵresetView(ctx.form.setData("password", passwordInput_r4.value)); });
            i0.ɵɵelementEnd();
            i0.ɵɵelement(15, "input-error", 8);
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(16, "div", 13)(17, "input", 14, 2);
            i0.ɵɵlistener("change", function Login_Template_input_change_17_listener() { i0.ɵɵrestoreView(_r1); const rememberInput_r5 = i0.ɵɵreference(18); return i0.ɵɵresetView(ctx.form.setData("remember", rememberInput_r5.checked)); });
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(19, "label", 15);
            i0.ɵɵtext(20, "Remember me");
            i0.ɵɵelementEnd()();
            i0.ɵɵelementStart(21, "button", 16);
            i0.ɵɵtext(22, "Log in");
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(23, "p", 17);
            i0.ɵɵtext(24, "New here? ");
            i0.ɵɵelementStart(25, "a", 18);
            i0.ɵɵtext(26, "Create an account");
            i0.ɵɵelementEnd()()()();
        } if (rf & 2) {
            i0.ɵɵproperty("title", "Log in to your account")("description", "Enter your email and password below to log in")("status", ctx.status());
            i0.ɵɵadvance(5);
            i0.ɵɵproperty("value", ctx.form.data.email);
            i0.ɵɵattribute("aria-invalid", ctx.form.errors.email ? "true" : null)("aria-describedby", ctx.form.errors.email ? "email-error" : null);
            i0.ɵɵadvance(2);
            i0.ɵɵproperty("id", "email-error")("message", ctx.form.errors.email);
            i0.ɵɵadvance(5);
            i0.ɵɵconditional(ctx.canResetPassword() ? 12 : -1);
            i0.ɵɵadvance();
            i0.ɵɵproperty("value", ctx.form.data.password);
            i0.ɵɵattribute("aria-invalid", ctx.form.errors.password ? "true" : null)("aria-describedby", ctx.form.errors.password ? "password-error" : null);
            i0.ɵɵadvance(2);
            i0.ɵɵproperty("id", "password-error")("message", ctx.form.errors.password);
            i0.ɵɵadvance(2);
            i0.ɵɵproperty("checked", ctx.form.data.remember);
            i0.ɵɵadvance(4);
            i0.ɵɵproperty("disabled", ctx.form.processing);
            i0.ɵɵadvance(4);
            i0.ɵɵproperty("href", ctx.route("register"), i0.ɵɵsanitizeUrl);
        } }, dependencies: [AuthLayout, InputError, Link], encapsulation: 2 }); }
}
(() => { (typeof ngDevMode === "undefined" || ngDevMode) && i0.ɵsetClassDebugInfo(Login, { className: "Login", filePath: "resources/js/pages/auth/login.component.ts", lineNumber: 80 }); })();
