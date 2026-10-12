import { usePage, type PageProps } from '@orieljs/inertia-react'
import { useEffect, useState } from 'react'
import { setTestsRun, testsRun } from '@/checklist'
import CopyButton from '@/components/CopyButton'
import Icon from '@/components/Icon'
import AppLayout from '@/layouts/AppLayout'
import { firstName } from '@/names'

export default function Dashboard({ gettingStarted }: PageProps<'Dashboard'>) {
  const { auth } = usePage().props
  // The manual tick lives in the browser: unticked on the server and until the page has loaded.
  const [ticked, setTicked] = useState(false)
  useEffect(() => setTicked(testsRun()), [])

  const steps = gettingStarted?.steps.map((step) => (step.key === 'tests' ? { ...step, done: ticked } : step)) ?? []
  const done = steps.filter((step) => step.done).length

  const tick = (value: boolean) => {
    setTestsRun(value)
    setTicked(value)
  }

  return (
    <AppLayout title="Dashboard">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="title">Welcome back, {firstName(auth.user?.name ?? '')}</h1>
          {gettingStarted ? (
            <p className="description">
              {done} of {steps.length} steps done. Each one ticks itself off.
            </p>
          ) : null}
        </div>
        {gettingStarted ? (
          <a className="btn btn-quiet" href="https://github.com/orieljs/framework#readme">
            Read the docs
            <Icon name="external" />
          </a>
        ) : null}
      </div>

      {gettingStarted ? (
        <div className="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
          <section className="card p-0 pb-1.5" aria-labelledby="getting-started">
            <div className="flex items-center justify-between gap-4 px-[22px] pt-4 pb-3">
              <h2 id="getting-started" className="section-title">
                Get started
              </h2>
              <progress className="progress" max={steps.length} value={done} aria-labelledby="getting-started" />
            </div>
            <ol>
              {steps.map((step) => (
                <li key={step.key} className="step" data-done={step.done ? '' : undefined}>
                  {step.key === 'tests' ? (
                    <input id="step-tests" type="checkbox" className="check" checked={step.done} onChange={(event) => tick(event.target.checked)} />
                  ) : (
                    <span className="check" aria-hidden="true">
                      <Icon name="check" />
                    </span>
                  )}
                  <div>
                    {step.key === 'tests' ? (
                      <label htmlFor="step-tests" className="step-title">
                        {step.title}
                      </label>
                    ) : (
                      <span className="step-title">
                        {step.title}
                        {step.done ? <span className="sr-only"> (done)</span> : null}
                      </span>
                    )}
                    {step.description ? <span className="step-text">{step.description}</span> : null}
                  </div>
                  {step.command ? <CopyButton command={step.command} /> : null}
                </li>
              ))}
            </ol>
          </section>

          <section className="card" aria-labelledby="your-app">
            <h2 id="your-app" className="section-title mb-2">
              Your app
            </h2>
            <dl className="facts">
              <div>
                <dt>Environment</dt>
                <dd>{gettingStarted.app.environment}</dd>
              </div>
              <div>
                <dt>Oriel</dt>
                <dd>{gettingStarted.app.oriel}</dd>
              </div>
              <div>
                <dt>Runtime</dt>
                <dd>{gettingStarted.app.runtime}</dd>
              </div>
              <div>
                <dt>Database</dt>
                <dd>{gettingStarted.app.database}</dd>
              </div>
              <div>
                <dt>Queue</dt>
                <dd>{gettingStarted.app.queue}</dd>
              </div>
              <div>
                <dt>Mail</dt>
                <dd>{gettingStarted.app.mail}</dd>
              </div>
              {gettingStarted.app.health ? (
                <div>
                  <dt>Health</dt>
                  <dd>
                    {gettingStarted.app.health.healthy ? (
                      <span className="healthy">{gettingStarted.app.health.path} is healthy</span>
                    ) : (
                      <span className="text-danger">{gettingStarted.app.health.path} reports a problem</span>
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>
        </div>
      ) : (
        <section className="card">
          <p className="text-body">You're logged in!</p>
        </section>
      )}
    </AppLayout>
  )
}
