/** See Task 9's writeup in the plan for exactly what this does and doesn't infer. */

type SplitPipe<S extends string> = S extends `${infer Head}|${infer Tail}` ? Head | SplitPipe<Tail> : S
type RuleName<T extends string> = T extends `${infer Name}:${string}` ? Name : T
type Names<S extends string> = RuleName<SplitPipe<S>>

type BaseType<S extends string> = 'array' extends Names<S>
  ? unknown[]
  : 'boolean' extends Names<S>
    ? boolean
    : 'integer' extends Names<S>
      ? number
      : 'numeric' extends Names<S>
        ? number
        : 'email' extends Names<S>
          ? string
          : 'url' extends Names<S>
            ? string
            : 'uuid' extends Names<S>
              ? string
              : 'date' extends Names<S>
                ? string
                : 'string' extends Names<S>
                  ? string
                  : unknown

/**
 * The inferred type for one rule string, e.g. 'nullable|integer' -> number | null. A non-literal `string` (a rules
 * object declared without `as const`) carries no rule names to read, so it infers unknown: without this guard every
 * `'x' extends string` check would match and the result would wrongly be `unknown[] | null`.
 */
export type InferRuleType<S extends string> = string extends S
  ? unknown
  : 'nullable' extends Names<S>
    ? BaseType<S> | null
    : BaseType<S>

/**
 * Best-effort: applies InferRuleType to every string-valued rule; array-form (mixed string/object) rules -> unknown.
 * Strips `readonly` (via `-readonly`) so a `Rules` object declared `as const` (the common way to get literal rule
 * strings for inference — see the Task 9 type test) still produces a plain, mutable validated-data shape, not a
 * readonly one; a mapped type otherwise carries the source's readonly modifier over by default.
 */
export type InferValidatedType<R> = {
  -readonly [K in keyof R]: R[K] extends string ? InferRuleType<R[K]> : unknown
}
