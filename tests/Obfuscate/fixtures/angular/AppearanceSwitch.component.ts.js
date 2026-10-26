import { booleanAttribute, Component, inject, input } from '@angular/core';
import { Icon } from '@/components/Icon.component';
import { AppearanceService } from '@/services/appearance.service';
import * as i0 from "@angular/core";
const _forTrack0 = ($index, $item) => $item.value;
function AppearanceSwitch_For_2_Conditional_1_Template(rf, ctx) { if (rf & 1) {
    i0.ɵɵnamespaceSVG();
    i0.ɵɵelement(0, "svg", 3);
} if (rf & 2) {
    const choice_r2 = i0.ɵɵnextContext().$implicit;
    i0.ɵɵproperty("icon", choice_r2.icon);
} }
function AppearanceSwitch_For_2_Conditional_2_Template(rf, ctx) { if (rf & 1) {
    i0.ɵɵtext(0);
} if (rf & 2) {
    const choice_r2 = i0.ɵɵnextContext().$implicit;
    i0.ɵɵtextInterpolate1(" ", choice_r2.label, " ");
} }
function AppearanceSwitch_For_2_Template(rf, ctx) { if (rf & 1) {
    const _r1 = i0.ɵɵgetCurrentView();
    i0.ɵɵelementStart(0, "button", 2);
    i0.ɵɵlistener("click", function AppearanceSwitch_For_2_Template_button_click_0_listener() { const choice_r2 = i0.ɵɵrestoreView(_r1).$implicit; const ctx_r2 = i0.ɵɵnextContext(); return i0.ɵɵresetView(ctx_r2.appearance.set(choice_r2.value)); });
    i0.ɵɵconditionalCreate(1, AppearanceSwitch_For_2_Conditional_1_Template, 1, 1, ":svg:svg", 3)(2, AppearanceSwitch_For_2_Conditional_2_Template, 1, 1);
    i0.ɵɵelementEnd();
} if (rf & 2) {
    const choice_r2 = ctx.$implicit;
    const ctx_r2 = i0.ɵɵnextContext();
    i0.ɵɵattribute("aria-pressed", ctx_r2.appearance.appearance() === choice_r2.value)("aria-label", ctx_r2.icons() ? choice_r2.label + " theme" : null)("title", ctx_r2.icons() ? choice_r2.label : null);
    i0.ɵɵadvance();
    i0.ɵɵconditional(ctx_r2.icons() ? 1 : 2);
} }
const choices = [
    { value: 'light', label: 'Light', icon: 'sun' },
    { value: 'dark', label: 'Dark', icon: 'moon' },
    { value: 'system', label: 'System', icon: 'monitor' },
];
/**
 * The Light / Dark / System switch: icons in the top bar (`<appearance-switch icons />`, named "Light theme", ...),
 * words on Settings → Appearance. The current choice is the pressed button.
 */
export class AppearanceSwitch {
    constructor() {
        this.icons = input(false, { ...(ngDevMode ? { debugName: "icons" } : /* istanbul ignore next */ {}), transform: booleanAttribute });
        this.appearance = inject(AppearanceService);
        this.choices = choices;
    }
    static { this.ɵfac = function AppearanceSwitch_Factory(__ngFactoryType__) { return new (__ngFactoryType__ || AppearanceSwitch)(); }; }
    static { this.ɵcmp = /*@__PURE__*/ i0.ɵɵdefineComponent({ type: AppearanceSwitch, selectors: [["appearance-switch"]], hostAttrs: [1, "contents"], inputs: { icons: [1, "icons"] }, decls: 3, vars: 3, consts: [["role", "group", 1, "seg"], ["type", "button"], ["type", "button", 3, "click"], [3, "icon"]], template: function AppearanceSwitch_Template(rf, ctx) { if (rf & 1) {
            i0.ɵɵelementStart(0, "div", 0);
            i0.ɵɵrepeaterCreate(1, AppearanceSwitch_For_2_Template, 3, 4, "button", 1, _forTrack0);
            i0.ɵɵelementEnd();
        } if (rf & 2) {
            i0.ɵɵclassProp("seg-icons", ctx.icons());
            i0.ɵɵattribute("aria-label", ctx.icons() ? "Theme" : "Appearance");
            i0.ɵɵadvance();
            i0.ɵɵrepeater(ctx.choices);
        } }, dependencies: [Icon], encapsulation: 2 }); }
}
(() => { (typeof ngDevMode === "undefined" || ngDevMode) && i0.ɵsetClassDebugInfo(AppearanceSwitch, { className: "AppearanceSwitch", filePath: "resources/js/components/appearanceswitch.component.ts", lineNumber: 40 }); })();
