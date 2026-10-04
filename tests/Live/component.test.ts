import { Collection } from '@orieljs/collections'
import { Component, Computed, ErrorBag, Locked } from '@orieljs/live'
import { describe, expect, test } from 'vitest'
import { stateOf } from '../../src/Oriel/Live/Component'
import { isCallable, isUpdatable } from '../../src/Oriel/Live/security'

class Post extends Component {
  static override computed = ['shout']
  title = 'Hello'
  items = [{ name: 'a' }]
  @Locked id = 1
  _draft = ''

  save() {}
  _helper() {}
  updatedTitle() {}
  @Locked
  purge() {}

  @Computed
  get upper() {
    return this.title.toUpperCase()
  }

  get shout() {
    return `${this.title}!`
  }

  render() {
    return '<div></div>'
  }
}

class Featured extends Post {
  pin() {}
}

describe('callable methods', () => {
  test('public methods declared on the component (and its parents below Component)', () => {
    expect(isCallable(new Post(), 'save')).toBe(true)
    expect(isCallable(new Featured(), 'pin')).toBe(true)
    expect(isCallable(new Featured(), 'save')).toBe(true)
  })

  test('never hooks, render, _private, $magic, @Locked, getters, fields, Component API or Object methods', () => {
    const post = new Post()
    for (const name of ['render', 'mount', 'boot', 'hydrate', 'dehydrate', 'updating', 'updated', 'updatedTitle', 'hydrateTitle', 'rendering', 'rendered', 'constructor', '_helper', '$refresh', 'purge', 'upper', 'shout', 'title', 'dispatch', 'validate', 'reset', 'redirect', 'skipRender', 'addError', '__invoke', 'getId', 'toString', 'valueOf', 'missing', '']) {
      expect(isCallable(post, name), name).toBe(false)
    }
  })

  test('never Object methods on a component built on another copy of Component', () => {
    // Another copy of the package marks its classes with the same registered symbol.
    const marker: unique symbol = Symbol.for('oriel:live.component') as never
    class Elsewhere {
      static [marker] = true
      save() {}
    }
    const component = new Elsewhere() as unknown as Component
    for (const name of ['valueOf', 'toString', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString']) {
      expect(isCallable(component, name), name).toBe(false)
    }
    expect(isCallable(component, 'save')).toBe(true)
  })
})

describe('updatable properties', () => {
  test('public fields and paths inside them', () => {
    expect(isUpdatable(new Post(), 'title')).toBe(true)
    expect(isUpdatable(new Post(), 'items.0.name')).toBe(true)
  })

  test('never @Locked, computed, _private, undeclared, prototype paths or empty segments', () => {
    for (const path of ['id', 'upper', 'shout', '_draft', 'missing', '__proto__', 'items.__proto__.x', 'title.constructor', 'items..name', '']) {
      expect(isUpdatable(new Post(), path), path).toBe(false)
    }
  })
})

/** A saved model as far as Live can tell (the ModelInstance contract). */
class Article {
  exists = true
  title = 'Hello'
  getKey() {
    return 1
  }
  getKeyName() {
    return 'id'
  }
  getTable() {
    return 'articles'
  }
}

class Board extends Component {
  article = new Article()
  articles = new Collection([new Article()])
  list = [new Article()]
  box: { article: Article; articles: Collection<Article>; note: string } = { article: new Article(), articles: new Collection([new Article()]), note: 'x' }
  rows = [{ cells: [{ text: 'a' }] }]
  settings = { theme: { color: 'red' } }

  render() {
    return '<div></div>'
  }
}

describe('models and collections in state', () => {
  test('never a model or collection field, nor a path into one', () => {
    for (const path of ['article', 'article.title', 'articles', 'articles.0', 'articles.0.title']) {
      expect(isUpdatable(new Board(), path), path).toBe(false)
    }
  })

  test('never a model or collection nested in an array or an object', () => {
    for (const path of ['list.0', 'list.0.title', 'box.article', 'box.article.title', 'box.articles', 'box.articles.0.title']) {
      expect(isUpdatable(new Board(), path), path).toBe(false)
    }
  })

  test('plain nested arrays and objects stay updatable', () => {
    for (const path of ['rows', 'rows.0', 'rows.0.cells.0.text', 'settings.theme.color', 'box.note']) {
      expect(isUpdatable(new Board(), path), path).toBe(true)
    }
  })
})

describe('helpers', () => {
  test('dispatch() queues events; self() and to() target them', () => {
    const post = new Post()
    post.dispatch('saved', { id: 1 })
    post.dispatch('refresh').self()
    post.dispatch('notify').to('sidebar').self().to(Featured)
    expect(stateOf(post).dispatches).toEqual([
      { name: 'saved', params: { id: 1 } },
      { name: 'refresh', params: {}, self: true },
      { name: 'notify', params: {}, to: Featured },
    ])
  })

  test('redirect() records the URL and whether to navigate', () => {
    const post = new Post()
    post.redirect('/posts', { navigate: true })
    expect(stateOf(post)).toMatchObject({ redirect: '/posts', redirectUsingNavigate: true })
    post.redirect('/home')
    expect(stateOf(post).redirectUsingNavigate).toBeUndefined()
  })

  test('the error bag', () => {
    const post = new Post()
    post.addError('title', 'Too short.')
    post.addError('title', 'Not unique.')
    post.addError('body', 'Required.')
    expect(post.errors).toBeInstanceOf(ErrorBag)
    expect(post.errors.has('title')).toBe(true)
    expect(post.errors.first('title')).toBe('Too short.')
    expect(post.errors.first()).toBe('Too short.')
    expect(post.errors.get('body')).toEqual(['Required.'])
    expect(post.errors.count()).toBe(3)
    post.resetErrorBag('title')
    expect(post.errors.toObject()).toEqual({ body: ['Required.'] })
    post.resetErrorBag()
    expect(post.errors.any()).toBe(false)
  })

  test('reset() restores initial values (all public fields, or the ones named)', () => {
    const post = new Post()
    post.title = 'Changed'
    post.items = []
    post.reset('title')
    expect(post.title).toBe('Hello')
    expect(post.items).toEqual([])
    post.reset()
    expect(post.items).toEqual([{ name: 'a' }])
  })

  test('skipRender() and state outside the instance', () => {
    const post = new Post()
    post.skipRender()
    expect(stateOf(post).skipRender).toBe(true)
    expect(Object.keys(post)).toEqual(['title', 'items', 'id', '_draft'])
  })
})
