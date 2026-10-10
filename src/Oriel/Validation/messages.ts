import { Str } from '@orieljs/support'

/** Humanizes a (possibly dotted) attribute key, e.g. "items.0.product_name" -> "items.0.product name". */
export function defaultAttributeName(key: string): string {
  return key
    .split('.')
    .map((segment) => Str.snake(segment).replace(/_/g, ' '))
    .join('.')
}

export function applyReplacements(template: string, replacements: Record<string, string>): string {
  return Object.entries(replacements).reduce((message, [key, value]) => message.replaceAll(`:${key}`, value), template)
}

/** Laravel's English lang/en/validation.php, reproduced as closely as possible (see plan Notes/assumptions). */
export const DEFAULT_MESSAGES: Record<string, string> = {
  required: 'The :attribute field is required.',
  required_if: 'The :attribute field is required when :other is :value.',
  required_unless: 'The :attribute field is required unless :other is in :values.',
  required_with: 'The :attribute field is required when :values is present.',
  required_with_all: 'The :attribute field is required when :values are present.',
  required_without: 'The :attribute field is required when :values is not present.',
  required_without_all: 'The :attribute field is required when none of :values are present.',
  string: 'The :attribute field must be a string.',
  integer: 'The :attribute field must be an integer.',
  numeric: 'The :attribute field must be a number.',
  boolean: 'The :attribute field must be true or false.',
  array: 'The :attribute field must be an array.',
  email: 'The :attribute field must be a valid email address.',
  url: 'The :attribute field must be a valid URL.',
  uuid: 'The :attribute field must be a valid UUID.',
  alpha: 'The :attribute field must only contain letters.',
  alpha_num: 'The :attribute field must only contain letters and numbers.',
  alpha_dash: 'The :attribute field must only contain letters, numbers, dashes and underscores.',
  regex: 'The :attribute field format is invalid.',
  lowercase: 'The :attribute field must be lowercase.',
  uppercase: 'The :attribute field must be uppercase.',
  current_password: 'The password is incorrect.',
  'password.letters': 'The :attribute field must contain at least one letter.',
  'password.mixed': 'The :attribute field must contain at least one uppercase and one lowercase letter.',
  'password.numbers': 'The :attribute field must contain at least one number.',
  'password.symbols': 'The :attribute field must contain at least one symbol.',
  confirmed: 'The :attribute field confirmation does not match.',
  same: 'The :attribute field must match :other.',
  different: 'The :attribute field must be different from :other.',
  accepted: 'The :attribute field must be accepted.',
  digits: 'The :attribute field must be :digits digits.',
  date: 'The :attribute field must be a valid date.',
  before: 'The :attribute field must be a date before :date.',
  after: 'The :attribute field must be a date after :date.',
  in: 'The selected :attribute is invalid.',
  not_in: 'The selected :attribute is invalid.',
  unique: 'The :attribute has already been taken.',
  exists: 'The selected :attribute is invalid.',
  file: 'The :attribute field must be a file.',
  image: 'The :attribute field must be an image.',
  mimes: 'The :attribute field must be a file of type: :values.',
  mimetypes: 'The :attribute field must be a file of type: :values.',
  extensions: 'The :attribute field must have one of the following extensions: :values.',
  dimensions: 'The :attribute field has invalid image dimensions.',
  'max.string': 'The :attribute field must not be greater than :max characters.',
  'max.numeric': 'The :attribute field must not be greater than :max.',
  'max.array': 'The :attribute field must not have more than :max items.',
  'max.file': 'The :attribute field must not be greater than :max kilobytes.',
  'min.string': 'The :attribute field must be at least :min characters.',
  'min.numeric': 'The :attribute field must be at least :min.',
  'min.array': 'The :attribute field must have at least :min items.',
  'min.file': 'The :attribute field must be at least :min kilobytes.',
  'between.string': 'The :attribute field must be between :min and :max characters.',
  'between.numeric': 'The :attribute field must be between :min and :max.',
  'between.array': 'The :attribute field must have between :min and :max items.',
  'between.file': 'The :attribute field must be between :min and :max kilobytes.',
  'size.string': 'The :attribute field must be :size characters.',
  'size.numeric': 'The :attribute field must be :size.',
  'size.array': 'The :attribute field must contain :size items.',
  'size.file': 'The :attribute field must be :size kilobytes.',
}
