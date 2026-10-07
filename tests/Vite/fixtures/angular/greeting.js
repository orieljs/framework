// ngc output (compilationMode "partial") of a one-component library, kept as generated: what a library like
// @orieljs/inertia-angular ships in dist/.
import { Component, input } from '@angular/core';
import * as i0 from "@angular/core";
export class Greeting {
    constructor() {
        this.name = input('Oriel', ...(ngDevMode ? [{ debugName: "name" }] : /* istanbul ignore next */ []));
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "21.2.25", ngImport: i0, type: Greeting, deps: [], target: i0.ɵɵFactoryTarget.Component }); }
    static { this.ɵcmp = i0.ɵɵngDeclareComponent({ minVersion: "17.1.0", version: "21.2.25", type: Greeting, isStandalone: true, selector: "oriel-greeting", inputs: { name: { classPropertyName: "name", publicName: "name", isSignal: true, isRequired: false, transformFunction: null } }, ngImport: i0, template: '<p class="greeting">Hello {{ name() }}</p>', isInline: true }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "21.2.25", ngImport: i0, type: Greeting, decorators: [{
            type: Component,
            args: [{ selector: 'oriel-greeting', template: '<p class="greeting">Hello {{ name() }}</p>' }]
        }], propDecorators: { name: [{ type: i0.Input, args: [{ isSignal: true, alias: "name", required: false }] }] } });
