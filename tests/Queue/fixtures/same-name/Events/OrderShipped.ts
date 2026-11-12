export class OrderShipped {
  readonly kind = 'event'
  constructor(public orderId: number) {}
}
