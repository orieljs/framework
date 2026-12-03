# @orieljs/validation

Validation for Oriel: rules for incoming data, form requests and error messages, as Laravel's validation. It is part of `@orieljs/framework`, which every Oriel app already installs, and is re-exported from it. In an app, import it from `@orieljs/framework`; `@orieljs/validation` is also published on its own.

```bash
npm install @orieljs/framework
```

```ts title="app/Http/Requests/StorePostRequest.ts"
import { FormRequest, Rule } from '@orieljs/framework'

export class StorePostRequest extends FormRequest {
  rules() {
    return {
      title: 'required|string|max:255',
      slug: ['required', 'alpha_dash', Rule.unique('posts', 'slug')],
      body: 'required|string',
      published_at: 'nullable|date',
    } as const
  }
}
```

In a controller, `await StorePostRequest.validate()` runs `authorize()` and `rules()` and returns the validated data, typed from the rules: write `rules()` with `as const` and no return type (it may be `async`). A failure sends the user back with the errors and the old input, or answers 422 with JSON. `await request().validate(rules)` and `Validator.make(data, rules)` validate without a class, and `Rule.unique()`, `Rule.exists()`, `Rule.in()` and `Rule.password()` build rule objects.

Documentation: https://orieljs.vercel.app/docs/validation

Status: beta. APIs may still change before 1.0.

## License

Oriel is open-source software licensed under the Apache License 2.0 (Apache-2.0; see `LICENSE` and `NOTICE`). The Oriel name and logo are trademarks; see `TRADEMARKS.md`.

Website: https://orieljs.vercel.app
