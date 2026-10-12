import { Component, Live } from '@orieljs/live'
import { AssertionError } from 'node:assert'
import { expect, test } from 'vitest'
import { LiveTest } from './support/LiveTest'

LiveTest.boot()

class Greeting extends Component {
  name = 'Ann & Bob'

  rename(): void {
    this.name = 'Cy'
  }

  render() {
    return (
      <div>
        <p>
          Hello <strong>{this.name}</strong>, it's <em>Live</em>
        </p>
        <img alt="a picture" src="/picture.png" />
        <p title="a title">Below</p>
      </div>
    )
  }
}

test('assertSeeText() looks in the text: the tags are stripped, the values escaped as in assertSee()', async () => {
  const greeting = await Live.test(Greeting)
  greeting.assertSeeText("Hello Ann & Bob, it's Live", 'Below')
  expect(() => greeting.assertSee('Hello Ann & Bob')).toThrow(AssertionError)
  greeting.assertSee('a title').assertDontSeeText('a title', 'a picture', 'strong')
  ;(await greeting.call('rename')).assertSeeText('Hello Cy').assertDontSeeText('Ann')
})

test('a failed assertion names the value and gives the text as the actual value', async () => {
  const greeting = await Live.test(Greeting)
  try {
    greeting.assertSeeText('Hello Bob')
    expect.unreachable()
  } catch (error) {
    expect(error).toBeInstanceOf(AssertionError)
    expect(error).toMatchObject({ message: 'Failed asserting that [Hello Bob] is in the rendered text.', expected: 'Hello Bob' })
    expect((error as AssertionError).actual).toContain("Hello Ann &amp; Bob, it&#039;s Live")
  }
  expect(() => greeting.assertDontSeeText('Below')).toThrow('Failed asserting that [Below] is not in the rendered text.')
})
