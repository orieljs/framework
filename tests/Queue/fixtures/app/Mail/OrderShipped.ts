export class OrderShipped {
  constructor(public orderId: number) {}
}

export function formatOrder(id: number): string {
  return `#${id}`
}

export const MAIL_FROM = 'shop@example.com'
