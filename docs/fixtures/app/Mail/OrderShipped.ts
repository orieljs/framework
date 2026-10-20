import { Mailable } from '@orieljs/framework'
import type { Content, Envelope } from '@orieljs/framework/contracts'
import type { Order } from '../Models/Order'

export class OrderShipped extends Mailable {
  constructor(public order: Order) {
    super()
  }

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped', with: { order: this.order } }
  }
}
