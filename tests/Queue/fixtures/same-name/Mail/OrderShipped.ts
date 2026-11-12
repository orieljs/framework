export class OrderShipped {
  readonly kind = 'mail'
  constructor(public orderId: number) {}
}
