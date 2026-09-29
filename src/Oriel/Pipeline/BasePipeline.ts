import type { Class, Container, OrielError, Pipe, PipeClosure, PipeNext, Pipeline } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** Turns a string pipe ('throttle:60,1' → name 'throttle', parameters ['60', '1']) into a class, closure or object. */
export type StringPipeResolver<T> = (name: string, parameters: string[]) => Class<object> | PipeClosure<T> | object

/** Thrown for pipeline setup/resolution failures (unresolvable string pipes, pipes missing their `via` method). */
export class PipelineError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'PipelineError'
}

// Duplicated in Routing's dispatch.ts on purpose: Http, Routing and Pipeline may not import each other.
const isClass = (value: unknown): value is Class<object> =>
  typeof value === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(value))

/** 'name:a,b' → ['name', ['a', 'b']] (Laravel's parsePipeString). */
function parsePipeString(pipe: string): [string, string[]] {
  const index = pipe.indexOf(':')
  if (index === -1) return [pipe, []]
  return [pipe.slice(0, index), pipe.slice(index + 1).split(',')]
}

/** Laravel's Illuminate\Pipeline\Pipeline. */
export class BasePipeline<T = unknown> implements Pipeline<T> {
  #passable: T | undefined
  #pipes: Array<Pipe<T>> = []
  #method = 'handle'
  #resolveString: StringPipeResolver<T> | undefined

  constructor(
    private readonly container?: Container,
    resolveString?: StringPipeResolver<T>,
  ) {
    this.#resolveString = resolveString
  }

  send(passable: T): this {
    this.#passable = passable
    return this
  }

  through(pipes: ReadonlyArray<Pipe<T>>): this {
    this.#pipes = [...pipes]
    return this
  }

  pipe(...pipes: Array<Pipe<T>>): this {
    this.#pipes.push(...pipes)
    return this
  }

  via(method: string): this {
    this.#method = method
    return this
  }

  resolveStringsUsing(resolver: StringPipeResolver<T>): this {
    this.#resolveString = resolver
    return this
  }

  async then<R>(destination: (passable: T) => R | Promise<R>): Promise<R> {
    const core: PipeNext<T> = async (passable) => destination(passable)
    const stack = this.#pipes.reduceRight<PipeNext<T>>(
      (next, pipe) => async (passable) => this.#carry(pipe, passable, next),
      core,
    )
    return (await stack(this.#passable as T)) as R
  }

  thenReturn(): Promise<T> {
    return this.then((passable) => passable)
  }

  #carry(pipe: Pipe<T>, passable: T, next: PipeNext<T>): unknown {
    if (typeof pipe === 'function' && !isClass(pipe)) return (pipe as PipeClosure<T>)(passable, next)

    let target: unknown = pipe
    let parameters: string[] = []
    const label = typeof pipe === 'string' ? pipe : pipe.name
    if (typeof pipe === 'string') {
      if (this.#resolveString === undefined) {
        throw new PipelineError(
          `Cannot resolve the pipe [${pipe}]: string pipes need a resolver. ` +
            'Pass one to new BasePipeline(container, resolver) or call resolveStringsUsing().',
        )
      }
      const [name, pipeParameters] = parsePipeString(pipe)
      parameters = pipeParameters
      target = this.#resolveString(name, parameters)
      if (typeof target === 'function' && !isClass(target)) return (target as PipeClosure<T>)(passable, next)
    }

    const instance = isClass(target) ? this.#build(target) : target
    const method = (instance as Record<string, unknown> | null | undefined)?.[this.#method]
    if (typeof method !== 'function') throw new PipelineError(`Pipe [${label}] has no [${this.#method}] method.`)
    return (method as (...args: unknown[]) => unknown).call(instance, passable, next, ...parameters)
  }

  /** Class pipes come from the current container (the request scope), so their inject() fields see this request. */
  #build(cls: Class<object>): object {
    const container = currentContainer() ?? this.container
    if (container === undefined) throw new PipelineError(`Cannot resolve the pipe [${cls.name}]: no container is available.`)
    return container.make(cls)
  }
}
