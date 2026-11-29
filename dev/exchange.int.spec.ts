import type { Element } from 'hast'

import { fromHtml } from 'hast-util-from-html'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import { describe, expect, it } from 'vitest'

import { renderMarkdownDocument } from '../src/core/renderMarkdown'
import { getRequestLineMethod, getTitleBadge } from '../src/directives/definitions/exchange'
import { lintMarkdownDirectives } from '../src/directives/diagnostics'

const EXCHANGE = [
  ':::exchange[Create a remote]',
  '',
  'Registers a remote by URL.',
  '',
  '```text title="Request"',
  'POST /v1/remotes',
  '```',
  '',
  '```json title="201 Created"',
  '{ "name": "origin" }',
  '```',
  '',
  '```json title="409 Conflict"',
  '{ "error": "exists" }',
  '```',
  '',
  ':::',
].join('\n')

function find(root: Element | string, predicate: (node: Element) => boolean): Element[] {
  const found: Element[] = []

  visit(typeof root === 'string' ? fromHtml(root, { fragment: true }) : root, 'element', (node) => {
    if (predicate(node)) found.push(node)
  })

  return found
}

const hasClass = (name: string) => (node: Element) =>
  Array.isArray(node.properties.className) && node.properties.className.includes(name)

function needsPair(list: Array<{ code?: string; line?: number }>) {
  return list.filter((entry) => entry.code === 'exchange-needs-pair').map((entry) => entry.line)
}

describe('exchange badges', () => {
  it('reads statuses by range and methods from titles', () => {
    expect(getTitleBadge('201 Created')).toEqual({ kind: 'status', text: '201', variant: '2xx' })
    expect(getTitleBadge('304')).toEqual({ kind: 'status', text: '304', variant: '3xx' })
    expect(getTitleBadge('404 Not Found')).toMatchObject({ variant: '4xx' })
    expect(getTitleBadge('503 Unavailable')).toMatchObject({ variant: '5xx' })
    expect(getTitleBadge('DELETE /v1/remotes/origin')).toEqual({ kind: 'method', text: 'DELETE', variant: 'delete' })
    for (const title of ['Request', '2010 report', '600 x', 'post /x', 'FETCH /x', 'Response 200'])
      expect(getTitleBadge(title), title).toBeUndefined()
  })

  it('reads the method of a request line', () => {
    expect(getRequestLineMethod('POST /v1/remotes HTTP/1.1')).toMatchObject({ text: 'POST' })
    expect(getRequestLineMethod('GET https://example.com/x')).toMatchObject({ text: 'GET' })
    expect(getRequestLineMethod('{ "a": 1 }')).toBeUndefined()
    expect(getRequestLineMethod('POST and more')).toBeUndefined()
  })
})

describe(':::exchange', () => {
  it('renders the title, the prose, then a request pane and the response panes', async () => {
    const { diagnostics, headings, html, text } = await renderMarkdownDocument(`# Remotes\n\n${EXCHANGE}`)
    const [root] = find(html, (node) => node.properties.dataDirective === 'exchange')
    const panes = find(root, (node) => node.properties.dataExchangePane !== undefined)

    expect(diagnostics.filter((entry) => entry.source !== 'code')).toEqual([])
    expect(root.properties).toMatchObject({ dataPanes: '3', dataTheme: 'default' })
    expect(root.properties.className).toEqual(expect.arrayContaining(['vl-md-exchange', 'vl-md-exchange--theme-default']))
    expect(root.children.map((child) => (child.type === 'element' ? child.properties.className : undefined))).toEqual([
      ['vl-md-exchange-title', 'not-prose'],
      expect.arrayContaining(['vl-md-exchange-body']),
      ['vl-md-exchange-panes'],
    ])
    expect(panes.map((node) => node.properties.dataExchangePane)).toEqual(['request', 'response', 'response'])
    expect(find(root, hasClass('vl-md-exchange-responses'))).toHaveLength(1)
    // The label is not a heading.
    expect(headings.map((heading) => heading.text)).toEqual(['Remotes'])
    expect(find(html, (node) => /^h\d$/.test(node.tagName))).toHaveLength(1)
    expect(text).toContain('Create a remote')
  })

  it('reads badges from the titles, keeping the caption text', async () => {
    const { html } = await renderMarkdownDocument(EXCHANGE)
    const captions = find(html, (node) => node.tagName === 'figcaption')

    expect(captions.map((node) => toString(node))).toEqual(['POST Request', '201 Created', '409 Conflict'])
    expect(find(html, hasClass('vl-md-exchange-method')).map((node) => node.properties.className)).toEqual([
      ['vl-md-exchange-method', 'vl-md-exchange-method--post'],
    ])
    expect(find(html, hasClass('vl-md-exchange-status')).map((node) => node.properties.className)).toEqual([
      ['vl-md-exchange-status', 'vl-md-exchange-status--2xx'],
      ['vl-md-exchange-status', 'vl-md-exchange-status--4xx'],
    ])
  })

  it('takes title, theme, palette and #id like other containers', async () => {
    const markdown = '# Create\n\n:::exchange{title="Create" theme="plain" palette="cyan" #create}\n\n```text\na\n```\n\n```text\nb\n```\n\n:::'
    const { diagnostics, html } = await renderMarkdownDocument(markdown)
    const [root] = find(html, (node) => node.properties.dataDirective === 'exchange')

    expect(diagnostics.filter((entry) => entry.source !== 'code')).toEqual([])
    expect(root.properties).toMatchObject({ id: 'create-1', dataTheme: 'plain' })
    expect(String(root.properties.style)).toContain('--pmd-')
    expect(toString(find(root, hasClass('vl-md-exchange-title'))[0])).toBe('Create')
  })

  it('reports exchange-needs-pair and still renders what it has', async () => {
    const markdown = [
      ':::exchange[One]',
      '',
      '```json',
      '{}',
      '```',
      '',
      '```usage',
      'orbit push',
      '```',
      '',
      ':::',
      '',
      ':::exchange[None]',
      'Just prose.',
      ':::',
      '',
      ':::exchange[Unclosed]',
    ].join('\n')
    const rendered = await renderMarkdownDocument(markdown)
    const editor = lintMarkdownDirectives(markdown)

    expect(needsPair(rendered.diagnostics)).toEqual([1, 13, 17])
    expect(needsPair(editor).sort()).toEqual([1, 13, 17])
    expect(find(rendered.html, (node) => node.properties.dataExchangePane === 'request')).toHaveLength(1)
    expect(rendered.html).toContain('data-directive="usage"')
  })

  it('counts only code blocks directly inside it', async () => {
    const markdown = ':::exchange\n\n- a\n\n  ```text\n  x\n  ```\n\n:::callout\n\n```text\ny\n```\n\n:::\n\n```text\nz\n```\n\n:::'
    const rendered = await renderMarkdownDocument(markdown)

    expect(needsPair(rendered.diagnostics)).toEqual([1])
    expect(needsPair(lintMarkdownDirectives(markdown))).toEqual([1])
  })

  it('reports an #id that had to change or has no letters as invalid-id, in the renderer and the linter', async () => {
    const markdown = ':::exchange{#Create_Remote}\n\n```text\na\n```\n\n```text\nb\n```\n\n:::\n\n:::exchange{#---}\n\n```text\na\n```\n\n```text\nb\n```\n\n:::'
    const rendered = await renderMarkdownDocument(markdown)
    const pick = (list: Array<{ code?: string; line?: number; message: string }>) =>
      list.filter((entry) => entry.code === 'invalid-id').map(({ line, message }) => `${line}:${message}`)
    const roots = find(rendered.html, (node) => node.properties.dataDirective === 'exchange')

    expect(pick(rendered.diagnostics)).toEqual([
      '1:The id "Create_Remote" on "exchange" is used as "create-remote": ids are lowercase letters, digits and "-", starting with a letter.',
      '13:The id "---" on "exchange" has no letters or digits; a generated id is used.',
    ])
    expect(pick(lintMarkdownDirectives(markdown))).toEqual(pick(rendered.diagnostics))
    expect(roots.map((node) => node.properties.id)).toEqual(['create-remote', undefined])
  })

  it('reports an unknown theme', async () => {
    const { warnings } = await renderMarkdownDocument(':::exchange{theme="loud"}\n\n```text\na\n```\n\n```text\nb\n```\n\n:::')

    expect(warnings.join('\n')).toContain('loud')
  })
})
