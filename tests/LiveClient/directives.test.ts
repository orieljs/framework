import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
beforeEach(() => server?.clear())
afterEach(() => Live.stop())

const $ = (selector: string) => document.querySelector(selector) as HTMLInputElement
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const state = () => JSON.parse($('#state').textContent!) as Record<string, unknown>

async function open(path: string): Promise<void> {
  await visit(server.url + path)
  Live.start()
}

function type(selector: string, value: string): void {
  $(selector).value = value
  $(selector).dispatchEvent(new window.Event('input', { bubbles: true }))
}

describe('o:model', () => {
  test('deferred by default: the value is sent with the next action', async () => {
    await open('/form')
    type('#name', 'An')
    await Live.settled()
    expect(server.updates).toHaveLength(0)
    expect(Live.first()!.get('name')).toBe('An')
    $('#submit').click()
    await Live.settled()
    expect(server.updates[0]!.components[0]!.updates).toEqual({ name: 'An' })
    expect($('#error').textContent).toBe('The name field must be at least 3 characters.')
    expect($('#name').value).toBe('An')
  })

  test('o:submit prevents the default submit; reset() empties the bound input', async () => {
    await open('/form')
    type('#name', 'Annabel')
    const event = new window.Event('submit', { bubbles: true, cancelable: true })
    $('form').dispatchEvent(event)
    await Live.settled()
    expect(event.defaultPrevented).toBe(true)
    expect($('#saved').textContent).toBe('Annabel')
    expect($('#name').value).toBe('')
    expect(document.querySelector('#error')).toBeNull()
  })

  test('-live sends after the debounce, once for several keystrokes', async () => {
    await open('/form')
    type('#search', 'o')
    type('#search', 'or')
    type('#search', 'ori')
    await sleep(120)
    await Live.settled()
    expect(server.updates).toHaveLength(1)
    expect(server.updates[0]!.components[0]!.updates).toEqual({ search: 'ori' })
    expect(state()).toMatchObject({ search: 'ori', searches: 1 })
  })

  test('-blur sends when the input loses focus', async () => {
    await open('/form')
    type('#email', 'a@b.c')
    await sleep(20)
    expect(server.updates).toHaveLength(0)
    $('#email').dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
    await sleep(20)
    await Live.settled()
    expect(state()).toMatchObject({ email: 'a@b.c' })
  })

  test('checkboxes bound to an array add and remove their value', async () => {
    await open('/form')
    $('#tag-b').checked = true
    $('#tag-b').dispatchEvent(new window.Event('change', { bubbles: true }))
    $('#tag-a').checked = true
    $('#tag-a').dispatchEvent(new window.Event('change', { bubbles: true }))
    expect(Live.first()!.get('tags')).toEqual(['b', 'a'])
    await Live.first()!.commit()
    expect(state()).toMatchObject({ tags: ['b', 'a'] })
    expect($('#tag-a').checked).toBe(true)
  })
})

describe('event modifiers', () => {
  const escape = (target: EventTarget) => target.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

  test('-window hears the event anywhere, -document anything that reaches the document', async () => {
    await open('/shortcuts')
    escape(window)
    await Live.settled()
    expect($('#log').textContent).toBe('window')
    escape(document.body)
    await Live.settled()
    expect($('#log').textContent).toBe('window,document,window')
    document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    await Live.settled()
    expect(server.updates).toHaveLength(2)
  })

  test('an event from inside the element runs a -window directive once; -stop keeps it from the page', async () => {
    await open('/shortcuts')
    escape($('#inside'))
    await Live.settled()
    expect($('#log').textContent).toBe('document,window')
    escape($('#search'))
    await Live.settled()
    expect($('#log').textContent).toBe('document,window,search')
  })

  test('-once runs the action for the first event only', async () => {
    await open('/shortcuts')
    $('#once').click()
    $('#once').click()
    await Live.settled()
    $('#once').click()
    await Live.settled()
    expect($('#log').textContent).toBe('once')
    expect(server.updates).toHaveLength(1)
  })

  test('events that don\'t bubble (media, a video\'s resize, toggle, close) reach their directive', async () => {
    await open('/shortcuts')
    for (const [selector, type] of [['#video', 'play'], ['#video', 'resize'], ['#details', 'toggle'], ['#dialog', 'close']] as const) {
      $(selector).dispatchEvent(new window.Event(type, { bubbles: false }))
      await Live.settled()
    }
    expect($('#log').textContent).toBe('play,resize,toggle,close')
    expect(server.updates).toHaveLength(4)
  })
})

describe('o:loading', () => {
  test('shows, hides, adds classes and attributes while the request runs', async () => {
    await open('/counter')
    expect($('#busy').style.display).toBe('none')
    expect($('#idle').style.display).toBe('')
    $('#slow').click()
    await sleep(20)
    expect($('#busy').style.display).toBe('')
    expect($('#idle').style.display).toBe('none')
    expect($('#slow').hasAttribute('disabled')).toBe(true)
    expect($('#slow').classList.contains('busy')).toBe(true)
    expect($('#targeted').style.display).toBe('none')
    await Live.settled()
    expect($('#busy').style.display).toBe('none')
    expect($('#idle').style.display).toBe('')
    expect($('#slow').hasAttribute('disabled')).toBe(false)
    expect($('#slow').classList.contains('busy')).toBe(false)
  })

  test('o:target limits an element to the named actions; -delay waits 200 ms', async () => {
    await open('/counter')
    $('#inc').click()
    await sleep(0)
    expect($('#targeted').style.display).toBe('')
    expect($('#delayed').style.display).toBe('none')
    await Live.settled()
    expect($('#targeted').style.display).toBe('none')
  })
})

describe('o:poll and o:offline', () => {
  test('o:poll-100ms calls the method on an interval', async () => {
    await open('/poll')
    await sleep(350)
    await Live.settled()
    expect(Number($('#ticks').textContent)).toBeGreaterThanOrEqual(2)
    Live.stop()
    const ticks = $('#ticks').textContent
    await sleep(200)
    expect($('#ticks').textContent).toBe(ticks)
  })

  test('o:offline elements show only while offline', async () => {
    await open('/counter')
    expect($('#offline').style.display).toBe('none')
    browserWindow.dispatchEvent(new browserWindow.Event('offline'))
    expect($('#offline').style.display).toBe('')
    browserWindow.dispatchEvent(new browserWindow.Event('online'))
    expect($('#offline').style.display).toBe('none')
  })
})

test('o:submit-once prevents every native submission and runs its action once', async () => {
  await open('/shortcuts')
  const submit = () => {
    const event = new window.Event('submit', { bubbles: true, cancelable: true })
    $('#once-form').dispatchEvent(event)
    return event
  }
  const first = submit()
  await Live.settled()
  const second = submit()
  await Live.settled()
  expect([first.defaultPrevented, second.defaultPrevented]).toEqual([true, true])
  expect($('#log').textContent).toBe('submit')
  expect(server.updates).toHaveLength(1)
})

test("o:submit-self leaves a form inside it alone: its native submission isn't prevented", async () => {
  await open('/shortcuts')
  const event = new window.Event('submit', { bubbles: true, cancelable: true })
  $('#plain-form').dispatchEvent(event)
  await Live.settled()
  expect(event.defaultPrevented).toBe(false)
  expect(server.updates).toHaveLength(0)
})

test('a page-wide o:submit-…-once that has run leaves the next form to submit natively', async () => {
  await open('/page-wide-submit')
  const submit = () => {
    const event = new window.Event('submit', { bubbles: true, cancelable: true })
    $('#elsewhere').dispatchEvent(event)
    return event
  }
  const first = submit()
  await Live.settled()
  const second = submit()
  await Live.settled()
  expect([first.defaultPrevented, second.defaultPrevented]).toEqual([true, false])
  expect($('#log').textContent).toBe('window')
  expect(server.updates).toHaveLength(1)
})

test("a form's own page-wide o:submit-…-once keeps preventing its native submission after it has run", async () => {
  await open('/own-form-once')
  const submit = () => {
    const event = new window.Event('submit', { bubbles: true, cancelable: true })
    $('#own').dispatchEvent(event)
    return event
  }
  const first = submit()
  await Live.settled()
  const second = submit()
  await Live.settled()
  expect([first.defaultPrevented, second.defaultPrevented]).toEqual([true, true])
  expect($('#log').textContent).toBe('own')
})
