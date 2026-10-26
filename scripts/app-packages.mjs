// The src/Oriel folders whose packages an app (or an installer) needs: scripts/pack-local.mjs packs them. Obfuscate is
// @orieljs/vite's dependency. A module of its own, so a test can read the list without packing anything.
export const APP_PACKAGES = ['Framework', 'Vite', 'Obfuscate', 'InertiaClient', 'InertiaReact', 'InertiaVue', 'InertiaSvelte', 'InertiaSolid', 'InertiaAngular', 'LiveClient', 'CreateApp', 'Create']
