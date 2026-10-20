/**
 * Credentials for third-party services (payment gateways, mail and SMS providers, …), kept in one place so packages
 * and your own code can read them with `config('services.stripe.key')` or `Config.string('services.stripe.key')`.
 * Take each value from the environment:
 *
 *   stripe: { key: env('STRIPE_KEY'), secret: env('STRIPE_SECRET') },
 */
export default {}
