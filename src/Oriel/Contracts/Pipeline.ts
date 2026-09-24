import { token, type Class } from './Container'

export type PipeNext<T> = (passable: T) => Promise<unknown>
export type PipeClosure<T> = (passable: T, next: PipeNext<T>) => Promise<unknown> | unknown
/** A class resolved from the container whose `via` method (default 'handle') is called; or a string alias 'name:param1,param2'. */
export type Pipe<T> = PipeClosure<T> | Class<object> | string

export interface Pipeline<T = unknown> {
  send(passable: T): this
  through(pipes: ReadonlyArray<Pipe<T>>): this
  pipe(...pipes: Array<Pipe<T>>): this
  /** Method called on class pipes. Default 'handle'. */
  via(method: string): this
  then<R>(destination: (passable: T) => R | Promise<R>): Promise<R>
  thenReturn(): Promise<T>
}

export interface PipelineFactory {
  make<T>(): Pipeline<T>
}
export const PipelineFactory = token<PipelineFactory>('Pipeline.Factory')
