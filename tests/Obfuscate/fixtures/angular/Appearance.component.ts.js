import { Component, inject } from '@angular/core';
import { AppearanceSwitch } from '@/components/AppearanceSwitch.component';
import { AppLayout } from '@/layouts/AppLayout.component';
import { SettingsLayout } from '@/layouts/SettingsLayout.component';
import { AppearanceService } from '@/services/appearance.service';
import { PageTitleService } from '@/services/page-title.service';
import * as i0 from "@angular/core";
const _forTrack0 = ($index, $item) => $item.value;
function Appearance_For_10_Template(rf, ctx) { if (rf & 1) {
    const _r1 = i0.ɵɵgetCurrentView();
    i0.ɵɵelementStart(0, "button", 7);
    i0.ɵɵlistener("click", function Appearance_For_10_Template_button_click_0_listener() { const preview_r2 = i0.ɵɵrestoreView(_r1).$implicit; const ctx_r2 = i0.ɵɵnextContext(); return i0.ɵɵresetView(ctx_r2.appearance.set(preview_r2.value)); });
    i0.ɵɵelement(1, "span", 8);
    i0.ɵɵtext(2);
    i0.ɵɵelementEnd();
} if (rf & 2) {
    const preview_r2 = ctx.$implicit;
    const ctx_r2 = i0.ɵɵnextContext();
    i0.ɵɵattribute("data-current", ctx_r2.appearance.appearance() === preview_r2.value ? "" : null);
    i0.ɵɵadvance();
    i0.ɵɵclassMap("preview-" + preview_r2.value);
    i0.ɵɵadvance();
    i0.ɵɵtextInterpolate1(" ", preview_r2.label, " ");
} }
const previews = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'system', label: 'System' },
];
export default class Appearance {
    static { this.layout = [AppLayout, SettingsLayout]; }
    constructor() {
        this.appearance = inject(AppearanceService);
        this.previews = previews;
        inject(PageTitleService).set('Appearance settings');
    }
    static { this.ɵfac = function Appearance_Factory(__ngFactoryType__) { return new (__ngFactoryType__ || Appearance)(); }; }
    static { this.ɵcmp = /*@__PURE__*/ i0.ɵɵdefineComponent({ type: Appearance, selectors: [["appearance-page"]], hostAttrs: [1, "contents"], decls: 11, vars: 0, consts: [[1, "card", "section"], [1, "grid", "content-start", "gap-1"], [1, "section-title"], [1, "description"], [1, "form"], ["aria-hidden", "true", 1, "previews"], ["type", "button", "tabindex", "-1", 1, "preview"], ["type", "button", "tabindex", "-1", 1, "preview", 3, "click"], [1, "preview-swatch"]], template: function Appearance_Template(rf, ctx) { if (rf & 1) {
            i0.ɵɵelementStart(0, "section", 0)(1, "div", 1)(2, "h2", 2);
            i0.ɵɵtext(3, "Appearance settings");
            i0.ɵɵelementEnd();
            i0.ɵɵelementStart(4, "p", 3);
            i0.ɵɵtext(5, "Update your account's appearance settings");
            i0.ɵɵelementEnd()();
            i0.ɵɵelementStart(6, "div", 4);
            i0.ɵɵelement(7, "appearance-switch");
            i0.ɵɵelementStart(8, "div", 5);
            i0.ɵɵrepeaterCreate(9, Appearance_For_10_Template, 3, 4, "button", 6, _forTrack0);
            i0.ɵɵelementEnd()()();
        } if (rf & 2) {
            i0.ɵɵadvance(9);
            i0.ɵɵrepeater(ctx.previews);
        } }, dependencies: [AppearanceSwitch], encapsulation: 2 }); }
}
(() => { (typeof ngDevMode === "undefined" || ngDevMode) && i0.ɵsetClassDebugInfo(Appearance, { className: "Appearance", filePath: "resources/js/pages/settings/appearance.component.ts", lineNumber: 47 }); })();
