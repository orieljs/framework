---
"@orieljs/framework": patch
---

A new command for editors.

**New**

- `oriel ide:info` prints your app described as one line of JSON, for editors: the OrielJS extension for VS Code reads it to complete validation rules, `config()` keys, `env()` names, view names and Live's `o:` actions and properties. It lists the commands with their arguments and options, the routes (as `route:list --json`), the config keys with their types and the file each comes from, the names in `.env` and `.env.example`, the views, the Live components with their actions and public properties, the validation rules (`extend()`ed ones too) and the Inertia pages. Secret values stay out: no value from `.env`, no setting whose key looks secret (`key`, `secret`, `password`, `token`, …) and no URL with credentials in it. `--pretty` indents the JSON.
- `describeComponent()` (Live), `pageNames()` (Inertia), `ValidationFactoryImpl.ruleNames()` and Live's `componentFiles()` are exported for tools.
