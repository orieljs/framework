import { Model } from '@orieljs/framework'

export class Flight extends Model {
  protected override fillable: string[] = ['name', 'number', 'departure', 'destination', 'price', 'discounted', 'delayed', 'active', 'arrival_time']
}
