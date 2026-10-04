import { Show, type Component, type JSX } from 'solid-js'

/** Show without its keyed overload, for createComponent() (the package has no JSX). */
export const When = Show as Component<{ when: boolean; fallback?: JSX.Element; children?: JSX.Element }>
