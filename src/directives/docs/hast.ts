import type { Element, ElementContent, Properties } from 'hast'

import type { DiagnosticPlace } from '../../core/diagnostics.js'
import type { DocEntry } from '../../core/renderData.js'
import type { MarkdownRenderConfig } from '../../types/core.js'
import type { LayoutDirectiveClassHelpers } from '../types.js'
import type { ResolvedDocsKind } from './kinds.js'
import type { DocsField, DocsModelEntry, DocsTableModel, StandaloneEntryModel } from './model.js'

import { applyDirectivePalette } from '../palette.js'
import { resolveDirectiveTheme } from '../themes.js'
import { BOOLEAN_FALSE_VALUES, BOOLEAN_TRUE_VALUES } from './binding.js'
import { getDocsKindField } from './kinds.js'
import { getEntryIdBase } from './model.js'
import { splitTypeAlternatives } from './text.js'

/**
 * The trusted scaffold of `docs-table` and `entry`, built in `applyHast`
 * after sanitizing. Authored content (cells, attribute values, entry bodies)
 * arrives as sanitized hast and is moved into the scaffold, never parsed or
 * stringified again; only the structure, ids and data-* hooks are made here.
 */

type Helpers = LayoutDirectiveClassHelpers

function element(tagName: string, properties: Properties, children: ElementContent[] = []): Element {
  return { type: 'element', children, properties, tagName }
}

function text(value: string): ElementContent {
  return { type: 'text', value }
}

function isElement(node: unknown): node is Element {
  return Boolean(node) && typeof node === 'object' && (node as Element).type === 'element'
}

function elementChildren(node: Element | undefined): Element[] {
  return (node?.children ?? []).filter(isElement)
}

function getProperty(node: Element, name: string): string | undefined {
  const value = node.properties?.[name]

  return typeof value === 'string' ? value : undefined
}

/** Pieces of a sanitized entry element: attribute fields, summary paragraph, body, child entries. */
type EntryPieces = {
  body: ElementContent[]
  children: Element[]
  fields: Map<string, ElementContent[]>
  summary?: ElementContent[]
}

function readEntryPieces(entry: Element, isChild: (node: Element) => boolean): EntryPieces {
  const pieces: EntryPieces = { body: [], children: [], fields: new Map() }

  for (const child of entry.children) {
    if (isElement(child) && getProperty(child, 'dataVlDocsFields') !== undefined) {
      for (const field of elementChildren(child)) {
        const key = getProperty(field, 'dataVlDocsField')
        if (key !== undefined) pieces.fields.set(key, field.children)
      }
      continue
    }

    if (isElement(child) && child.tagName === 'p' && getProperty(child, 'dataVlDocsSummary') !== undefined) {
      pieces.summary = child.children
      continue
    }

    if (isElement(child) && isChild(child)) {
      pieces.children.push(child)
      continue
    }

    pieces.body.push(child)
  }

  return pieces
}

/** Drops the whitespace-only text nodes remark-rehype puts between blocks. */
function trimBlocks(nodes: ElementContent[]): ElementContent[] {
  return nodes.filter((node) => !(node.type === 'text' && !node.value.trim()))
}

function isTruthy(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase()

  if ((BOOLEAN_TRUE_VALUES as readonly string[]).includes(normalized)) return true
  if ((BOOLEAN_FALSE_VALUES as readonly string[]).includes(normalized)) return false

  return undefined
}

type RenderContext = {
  /** Entry ids by name, for type chips that name another entry of the table. */
  idsByName: Map<string, string>
  kind: ResolvedDocsKind
}

function codeOf(value: string): Element {
  return element('code', {}, [text(value)])
}

function onlyCode(content: ElementContent[]): Element | undefined {
  const trimmed = content.filter((node) => !(node.type === 'text' && !node.value.trim()))

  return trimmed.length === 1 && isElement(trimmed[0]) && trimmed[0].tagName === 'code' ? trimmed[0] : undefined
}

/** A field value in its kind's rendering. `content` is the sanitized authored hast. */
function renderValue(
  key: string,
  field: DocsField | undefined,
  content: ElementContent[],
  context: RenderContext,
  placement: 'badge' | 'cell' | 'line',
): ElementContent[] {
  if (!field) return []

  const definition = getDocsKindField(context.kind, key)
  const value = field.text

  switch (definition.render) {
    case 'badge': {
      if (placement === 'badge') {
        const bare = isTruthy(value) === true || value === ''

        return bare ? [text(definition.label)] : [text(`${definition.label} `), ...content]
      }

      return value ? [element('span', { className: ['vl-md-docs-badge'], dataField: key }, content)] : []
    }
    case 'boolean': {
      const truthy = isTruthy(value) ?? (value.toLowerCase() === 'partial' ? undefined : null)

      if (placement === 'badge') return truthy === false ? [] : truthy ? [text(definition.label)] : content
      if (truthy === null) return content

      const state = truthy === undefined ? 'partial' : truthy ? 'yes' : 'no'
      const label = state === 'partial' ? 'Partial' : state === 'yes' ? 'Yes' : 'No'

      return [element('span', { className: ['vl-md-docs-mark'], dataValue: state }, [text(label)])]
    }
    case 'code': {
      if (!value) return []

      return [onlyCode(content) ?? codeOf(value)]
    }
    case 'type': {
      const parts = splitTypeAlternatives(value)
      const chips: ElementContent[] = []

      parts.forEach((part, index) => {
        if (index > 0)
          chips.push(
            element('span', { ariaHidden: 'true', className: ['vl-md-docs-type-sep'] }, [text(' | ')]),
            element('span', { className: ['sr-only'] }, [text(' or ')]),
          )

        const target = context.idsByName.get(part)
        const chip = element('code', { className: ['vl-md-docs-type'] }, [text(part)])

        chips.push(target ? element('a', { className: ['vl-md-docs-type-link'], href: `#${target}` }, [chip]) : chip)
      })

      return chips.length > 0 ? [element('span', { className: ['vl-md-docs-types'], dataField: key }, chips)] : []
    }
    default:
      return content
  }
}

type RowView = {
  /** Detail row id (table layouts) or children container id (list layout), when the row has one. */
  detailId?: string
  entry: DocsModelEntry
  id: string
  /** Row header id, for the detail cell's `headers` (table layouts with a detail). */
  nameId?: string
  pieces?: EntryPieces
  rowCells: Element[]
}

function fieldContent(view: RowView, key: string): ElementContent[] {
  const field = view.entry.fields.get(key)
  if (!field) return []

  if (field.origin === 'cell') return view.rowCells[field.column ?? -1]?.children ?? []

  return view.pieces?.fields.get(key) ?? []
}

function summaryContent(view: RowView): ElementContent[] {
  const summary = view.entry.summary
  if (!summary) return []

  if (summary.origin === 'cell') return view.rowCells[summary.column ?? -1]?.children ?? []
  if (summary.origin === 'attribute') return view.pieces?.fields.get('summary') ?? []

  return view.pieces?.summary ?? []
}

function badgeElements(
  view: RowView,
  keys: readonly string[],
  context: RenderContext,
  className: string,
): ElementContent[] {
  const out: ElementContent[] = []

  for (const key of keys) {
    const content = renderValue(key, view.entry.fields.get(key), fieldContent(view, key), context, 'badge')
    if (content.length === 0) continue

    out.push(text(' '), element('span', { className: [className], dataField: key }, content))
  }

  return out
}

type FieldPlacement = { badges: string[]; inline: string[]; lines: string[] }

/** Where each non-column field goes: beside the name, after it, or as a labelled line. */
function placeFields(entry: DocsModelEntry | StandaloneEntryModel, kind: ResolvedDocsKind, columns: ReadonlySet<string>): FieldPlacement {
  const placement: FieldPlacement = { badges: [], inline: [], lines: [] }

  for (const key of entry.fields.keys()) {
    if (columns.has(key)) continue

    const definition = getDocsKindField(kind, key)

    if (definition.inline) placement.inline.push(key)
    else if (definition.render === 'badge' || definition.render === 'boolean') placement.badges.push(key)
    else placement.lines.push(key)
  }

  return placement
}

function fieldLines(view: RowView, keys: readonly string[], context: RenderContext): Element | undefined {
  const items = keys.flatMap((key) => {
    const value = renderValue(key, view.entry.fields.get(key), fieldContent(view, key), context, 'line')
    if (value.length === 0) return []

    return [
      element('div', { className: ['vl-md-entry-field'], dataField: key }, [
        element('dt', {}, [text(getDocsKindField(context.kind, key).label)]),
        element('dd', {}, value),
      ]),
    ]
  })

  return items.length > 0 ? element('dl', { className: ['vl-md-entry-fields'] }, items) : undefined
}

function nameText(view: RowView, model: DocsTableModel): string {
  return model.layout === 'table' || !model.tree ? view.entry.name : view.entry.segment
}

function nameElement(view: RowView, model: DocsTableModel, context: RenderContext): Element {
  const definition = getDocsKindField(context.kind, 'name')
  const label = nameText(view, model)
  const cell = view.rowCells[0]?.children
  const useCell = definition.render === 'markdown' && cell && label === view.entry.name
  const content: ElementContent[] =
    definition.render === 'markdown'
      ? useCell
        ? cell
        : [text(label)]
      : [onlyCode(cell && label === view.entry.name ? cell : []) ?? codeOf(label)]

  return anchorElement(view.id, content)
}

/** The row permalink; `--code` when the name is all code (styled as a plain monospace name). */
function anchorElement(id: string, content: ElementContent[]): Element {
  const code = content.length === 1 && isElement(content[0]) && content[0].tagName === 'code'

  return element('a', { className: ['vl-md-docs-anchor', ...(code ? ['vl-md-docs-anchor--code'] : [])], href: `#${id}` }, content)
}

function toggleButton(kind: 'children' | 'detail', expanded: boolean, controls: string[], name: string): Element {
  return element(
    'button',
    {
      type: 'button',
      ariaControls: controls,
      ariaExpanded: expanded ? 'true' : 'false',
      className: ['vl-md-docs-toggle', `vl-md-docs-toggle--${kind}`],
      dataDocsToggle: kind,
    },
    [
      element('span', { ariaHidden: 'true', className: ['vl-md-docs-toggle-icon'] }),
      element('span', { className: ['sr-only'] }, [text(kind === 'children' ? `Entries under ${name}` : `Details of ${name}`)]),
    ],
  )
}

function isVisible(entry: DocsModelEntry, model: DocsTableModel): boolean {
  if (model.layout === 'table') return true

  return model.expand === 'all' || entry.depth <= model.expand
}

function childrenExpanded(entry: DocsModelEntry, model: DocsTableModel): boolean {
  return model.layout === 'table' || model.expand === 'all' || entry.depth < model.expand
}

function columnHeader(model: DocsTableModel, headerCells: Element[], index: number): Element {
  const column = model.columns[index]
  const content = column.header !== undefined && headerCells[column.header] ? headerCells[column.header].children : [text(column.label)]

  return element('th', { dataField: column.key, role: 'columnheader', scope: 'col' }, content)
}

export function toDocEntry(
  entry: {
    depth: number
    fact?: string
    fields: Map<string, DocsField>
    key: string
    kind: string
    name: string
    path: string[]
    place?: DiagnosticPlace
    summary?: DocsField
    synthetic?: boolean
  },
  id: string,
  extra: Partial<DocEntry>,
): DocEntry {
  const fields: Record<string, string> = {}
  const values: Record<string, string> = {}

  for (const [key, field] of entry.fields) {
    fields[key] = field.raw
    values[key] = field.text
  }

  return {
    depth: entry.depth,
    ...(entry.fact ? { fact: entry.fact } : {}),
    id,
    fields,
    key: entry.key,
    kind: entry.kind,
    ...(entry.place ? { line: entry.place.line } : {}),
    name: entry.name,
    path: [...entry.path],
    ...(entry.summary ? { summary: entry.summary.raw } : {}),
    ...(entry.synthetic ? { synthetic: true as const } : {}),
    values,
    ...extra,
  }
}

/** What a table-layout row puts in its detail row, if anything. */
function detailParts(view: RowView, columnKeys: ReadonlySet<string>, context: RenderContext) {
  const placement = placeFields(view.entry, context.kind, columnKeys)
  const showSummaryInDetail = !columnKeys.has('summary') && summaryContent(view).length > 0
  const lines = fieldLines(view, placement.lines, context)
  const body = trimBlocks(view.pieces?.body ?? [])

  return { body, hasDetail: showSummaryInDetail || Boolean(lines) || body.length > 0, lines, placement, showSummaryInDetail }
}

function tableRowClass(model: DocsTableModel, position: number): string[] {
  return ['vl-md-docs-row', ...(model.striped && position % 2 === 1 ? ['vl-md-docs-row--alt'] : [])]
}

function buildTableRows(model: DocsTableModel, views: RowView[], context: RenderContext): ElementContent[] {
  const columnKeys = new Set(model.columns.map((column) => column.key))
  const rows: ElementContent[] = []

  views.forEach((view, position) => {
    const { entry } = view
    const visible = isVisible(entry, model)
    const { body, hasDetail, lines, placement, showSummaryInDetail } = detailParts(view, columnKeys, context)
    const childIds = entry.children.map((child) => views[child].id)
    const name = nameText(view, model)
    const nameCell = element(
      'th',
      {
        // The row header's accessible name is the entry name alone, not its toggles' labels.
        ariaLabel: name,
        className: ['vl-md-docs-name-cell'],
        dataField: 'name',
        dataLabel: model.columns[0]?.label ?? 'Name',
        ...(view.nameId ? { id: view.nameId } : {}),
        role: 'rowheader',
        scope: 'row',
      },
      [
        element(
          'div',
          { className: ['vl-md-docs-name'], style: `--pmd-docs-depth:${entry.depth}` },
          [
            ...(model.layout === 'tree' && childIds.length > 0
              ? [toggleButton('children', childrenExpanded(entry, model), childIds, name)]
              : []),
            nameElement(view, model, context),
            ...placement.inline.flatMap((key): ElementContent[] => [
              text(' '),
              element(
                'span',
                { className: ['vl-md-docs-inline'], dataField: key },
                renderValue(key, entry.fields.get(key), fieldContent(view, key), context, 'line'),
              ),
            ]),
            ...badgeElements(view, placement.badges, context, 'vl-md-docs-badge'),
            ...(hasDetail && view.detailId ? [toggleButton('detail', entry.open, [view.detailId], name)] : []),
          ],
        ),
      ],
    )
    const cells = model.columns.slice(1).map((column) =>
      element(
        'td',
        { dataField: column.key, dataLabel: column.label, role: 'cell' },
        column.key === 'summary'
          ? summaryContent(view)
          : renderValue(column.key, entry.fields.get(column.key), fieldContent(view, column.key), context, 'cell'),
      ),
    )

    rows.push(
      element(
        'tr',
        {
          className: tableRowClass(model, position),
          dataDepth: String(entry.depth),
          dataEntry: entry.name,
          dataKind: entry.kind,
          ...(entry.parent >= 0 ? { dataParent: views[entry.parent].id } : {}),
          ...(entry.synthetic ? { dataSynthetic: '' } : {}),
          id: view.id,
          hidden: visible ? undefined : true,
          role: 'row',
          style: `--pmd-docs-depth:${entry.depth}`,
        },
        [nameCell, ...cells],
      ),
    )

    if (hasDetail && view.detailId)
      rows.push(
        element(
          'tr',
          {
            id: view.detailId,
            className: ['vl-md-docs-detail-row'],
            dataDepth: String(entry.depth),
            dataEntryDetail: view.id,
            hidden: visible && entry.open ? undefined : true,
            role: 'row',
          },
          [
            element(
              'td',
              {
                className: ['vl-md-docs-detail'],
                colSpan: model.columns.length,
                style: `--pmd-docs-depth:${entry.depth}`,
                ...(view.nameId ? { headers: [view.nameId] } : {}),
                role: 'cell',
              },
              [
                ...(showSummaryInDetail ? [element('p', {}, summaryContent(view))] : []),
                ...(lines ? [lines] : []),
                ...body,
              ],
            ),
          ],
        ),
      )
  })

  return rows
}

function entryBlock(
  view: RowView,
  options: {
    childBlocks: Element[]
    childrenExpanded: boolean
    childrenId?: string
    columns: ReadonlySet<string>
    context: RenderContext
    name: string
    nameElement: Element
    theme: ReturnType<typeof resolveDirectiveTheme>
  },
  helpers: Helpers,
): Element {
  const { context, theme } = options
  const placement = placeFields(view.entry, context.kind, new Set())
  const lines = fieldLines(view, placement.lines, context)
  const summary = summaryContent(view)
  const body = trimBlocks(view.pieces?.body ?? [])
  const childIds = options.childrenId ? [options.childrenId] : []

  return element(
    'div',
    {
      id: view.id,
      className: helpers.mergeClassNames('vl-md-entry', theme.hookClassName, theme.modifierClassName, theme.classes),
      dataDepth: String(view.entry.depth),
      dataEntry: view.entry.name,
      dataKind: view.entry.kind,
      dataTheme: theme.name,
    },
    [
      element('div', { className: ['vl-md-entry-head'] }, [
        ...(childIds.length > 0 && options.childBlocks.length > 0
          ? [toggleButton('children', options.childrenExpanded, childIds, options.name)]
          : []),
        options.nameElement,
        ...placement.inline.flatMap((key): ElementContent[] => [
          text(' '),
          element(
            'span',
            { className: ['vl-md-docs-inline'], dataField: key },
            renderValue(key, view.entry.fields.get(key), fieldContent(view, key), context, 'line'),
          ),
        ]),
        ...badgeElements(view, placement.badges, context, 'vl-md-docs-badge'),
      ]),
      ...(lines ? [lines] : []),
      ...(summary.length > 0 ? [element('div', { className: ['vl-md-entry-summary'] }, [element('p', {}, summary)])] : []),
      ...(body.length > 0 ? [element('div', { className: ['vl-md-entry-body'] }, body)] : []),
      ...(options.childBlocks.length > 0
        ? [
            element(
              'div',
              {
                className: ['vl-md-entry-children'],
                hidden: options.childrenExpanded ? undefined : true,
                ...(options.childrenId ? { id: options.childrenId } : {}),
              },
              options.childBlocks,
            ),
          ]
        : []),
    ],
  )
}

function buildList(model: DocsTableModel, views: RowView[], context: RenderContext, config: MarkdownRenderConfig, helpers: Helpers): Element {
  const build = (index: number): Element => {
    const view = views[index]
    const theme = resolveDirectiveTheme('entry', view.entry.entry?.attributes.theme, config.themes)
    const childBlocks = view.entry.children.map(build)

    return entryBlock(
      view,
      {
        childBlocks,
        childrenExpanded: childrenExpanded(view.entry, model),
        ...(view.detailId ? { childrenId: view.detailId } : {}),
        name: nameText(view, model),
        columns: new Set(),
        context,
        nameElement: nameElement(view, model, context),
        theme,
      },
      helpers,
    )
  }

  return element('div', { className: ['vl-md-docs-list'] }, [
    ...(model.caption ? [element('p', { className: ['vl-md-docs-caption'] }, [text(model.caption)])] : []),
    ...model.roots.map(build),
  ])
}

/**
 * Controls the client component wires up: the filter box (`filter`) and
 * expand / collapse all (when something can collapse), with a live status.
 * Server-rendered `hidden`: the client shows it, so without scripting there
 * are no dead controls (and every row is shown by the no-script CSS).
 */
function toolbar(model: DocsTableModel, views: RowView[]): Element | undefined {
  const collapsible =
    model.layout === 'list'
      ? views.some((view) => view.detailId)
      : views.some((view) => view.detailId) || (model.layout === 'tree' && views.some((view) => view.entry.children.length > 0))

  if (model.filter === undefined && !collapsible) return undefined

  const label = model.caption ?? 'entries'

  return element('div', { className: ['vl-md-docs-toolbar'], dataDocsToolbar: '', hidden: true }, [
    ...(model.filter !== undefined
      ? [
          element('input', {
            type: 'search',
            ariaLabel: `Filter ${label}`,
            autoComplete: ['off'],
            className: ['vl-md-docs-filter'],
            dataDocsFilter: '',
            placeholder: model.filter || 'Filter…',
            spellCheck: 'false',
          }),
        ]
      : []),
    element('span', { className: ['vl-md-docs-status'], dataDocsStatus: '', role: 'status' }),
    ...(collapsible
      ? [
          element('span', { className: ['vl-md-docs-actions'] }, [
            element('button', { type: 'button', className: ['vl-md-docs-action'], dataDocsExpand: 'all' }, [text('Expand all')]),
            element('button', { type: 'button', className: ['vl-md-docs-action'], dataDocsExpand: 'none' }, [text('Collapse all')]),
          ]),
        ]
      : []),
  ])
}

function getStringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

/** Builds the `docs-table` scaffold into `node` and records its entries. */
export function applyDocsTableHast(node: Element, model: DocsTableModel, config: MarkdownRenderConfig, helpers: Helpers) {
  const ownPrefix = `${getProperty(node, 'dataVlDocsTable')}:`
  const isOwnEntry = (child: Element) => getProperty(child, 'dataVlDocsEntry')?.startsWith(ownPrefix) === true
  const entryElements = new Map<number, Element>()
  const above: ElementContent[] = []
  const below: ElementContent[] = []
  let table: Element | undefined
  let seenRows = false

  const collect = (entry: Element) => {
    const index = Number(getProperty(entry, 'dataVlDocsEntry')!.slice(ownPrefix.length))

    entryElements.set(index, entry)
    for (const child of elementChildren(entry)) if (isOwnEntry(child)) collect(child)
  }

  for (const child of node.children) {
    if (isElement(child) && !table && child.tagName === 'table' && getProperty(child, 'dataVlDocsSource') !== undefined) {
      table = child
      seenRows = true
      continue
    }

    if (isElement(child) && isOwnEntry(child)) {
      collect(child)
      seenRows = true
      continue
    }

    if (child.type === 'text' && !child.value.trim()) continue
    ;(seenRows ? below : above).push(child)
  }

  const rowElements = new Map<number, Element>()
  let headerCells: Element[] = []

  for (const section of elementChildren(table))
    for (const row of elementChildren(section)) {
      if (getProperty(row, 'dataVlDocsHead') !== undefined) headerCells = elementChildren(row)

      const index = getProperty(row, 'dataVlDocsRow')
      if (index !== undefined) rowElements.set(Number(index), row)
    }

  const context: RenderContext = { idsByName: new Map(), kind: model.kind }
  const columnKeys = new Set(model.columns.map((column) => column.key))

  // Ids in tree order. Only a row with a detail (table layouts) or with
  // children (list layout) reserves its companion ids too.
  const views: RowView[] = model.entries.map((entry) => {
    const element = entry.entry ? entryElements.get(entry.index) : undefined
    const view: RowView = {
      id: '',
      entry,
      ...(element ? { pieces: readEntryPieces(element, isOwnEntry) } : {}),
      rowCells: entry.row !== undefined ? elementChildren(rowElements.get(entry.row)) : [],
    }
    const base = entry.idOverride ?? getEntryIdBase(model.prefix, entry.path)

    if (model.layout === 'list') {
      const [id, childrenId] = helpers.reserveIds(entry.children.length > 0 ? [base, `${base}--children`] : [base])

      return { ...view, id, ...(childrenId ? { detailId: childrenId } : {}) }
    }

    if (!detailParts(view, columnKeys, context).hasDetail) return { ...view, id: helpers.reserveIds([base])[0] }

    const [id, detailId, nameId] = helpers.reserveIds([base, `${base}--detail`, `${base}--name`])

    return { ...view, id, detailId, nameId }
  })

  for (const view of views) if (!context.idsByName.has(view.entry.name)) context.idsByName.set(view.entry.name, view.id)

  const theme = resolveDirectiveTheme('docsTable', model.theme, config.themes)
  const wrapperId = model.id ? helpers.reserveIds([model.id])[0] : undefined
  const scaffold =
    model.layout === 'list'
      ? buildList(model, views, context, config, helpers)
      : element('div', { className: ['pmd-table', 'overflow-x-auto', 'vl-md-docs-table-scroll'] }, [
          // Explicit roles keep table semantics when the stacked layout sets display:block.
          element('table', { className: ['vl-md-docs-table-grid'], role: 'table' }, [
            ...(model.caption ? [element('caption', {}, [text(model.caption)])] : []),
            element('thead', { role: 'rowgroup' }, [
              element('tr', { role: 'row' }, model.columns.map((_, index) => columnHeader(model, headerCells, index))),
            ]),
            element('tbody', { role: 'rowgroup' }, buildTableRows(model, views, context)),
          ]),
        ])

  node.tagName = 'div'
  node.properties = {
    className: helpers.mergeClassNames(
      theme.hookClassName,
      theme.modifierClassName,
      `vl-md-docs-table--layout-${model.layout}`,
      model.dense ? 'vl-md-docs-table--dense' : undefined,
      model.striped ? 'vl-md-docs-table--striped' : undefined,
      theme.classes,
    ),
    ...(model.dense ? { dataDense: '' } : {}),
    dataDirective: 'docs-table',
    dataExpand: String(model.expand),
    ...(model.filter !== undefined ? { dataFilter: model.filter } : {}),
    dataKind: model.kind.name,
    dataLayout: model.layout,
    ...(model.palette ? { dataPalette: model.palette } : {}),
    dataStack: model.stack,
    ...(model.striped ? { dataStriped: '' } : {}),
    dataTheme: theme.name,
    dataVlLayout: 'docs-table',
    ...(wrapperId ? { id: wrapperId } : {}),
  }
  applyDirectivePalette(node, config)
  const controls = toolbar(model, views)

  node.children = [...above, ...(controls ? [controls] : []), scaffold, ...below]

  const tableInfo = {
    ...(model.caption ? { caption: model.caption } : {}),
    ...(model.from ? { from: model.from } : {}),
    ...(wrapperId ? { id: wrapperId } : {}),
    kind: model.kind.name,
  }

  helpers.recordEntries(
    views.map((view) =>
      toDocEntry(view.entry, view.id, {
        ...(view.entry.parent >= 0 ? { parent: views[view.entry.parent].id } : {}),
        table: tableInfo,
      }),
    ),
    model.place,
  )
}

/** Builds a standalone `:::entry` reference block into `node` and records it. */
export function applyStandaloneEntryHast(
  node: Element,
  model: StandaloneEntryModel,
  place: DiagnosticPlace | undefined,
  config: MarkdownRenderConfig,
  helpers: Helpers,
) {
  const pieces = readEntryPieces(node, () => false)
  const base = model.idOverride ?? getEntryIdBase('', [model.name])
  const [id] = helpers.reserveIds([base])
  const entry: DocsModelEntry = {
    children: [],
    depth: 0,
    ...(model.entry ? { entry: model.entry } : {}),
    ...(model.fact ? { fact: model.fact } : {}),
    name: model.name,
    fields: model.fields,
    index: 0,
    key: model.key,
    kind: model.rowKind,
    open: true,
    parent: -1,
    path: [model.name],
    ...(place ? { place } : {}),
    segment: model.name,
    ...(model.summary ? { summary: model.summary } : {}),
    synthetic: false,
  }
  const view: RowView = { id, entry, pieces, rowCells: [] }
  const context: RenderContext = { idsByName: new Map(), kind: model.kind }
  const theme = resolveDirectiveTheme('entry', getStringOrUndefined(node.properties.dataTheme), config.themes)
  const definition = getDocsKindField(model.kind, 'name')
  const block = entryBlock(
    view,
    {
      name: model.name,
      childBlocks: [],
      childrenExpanded: true,
      columns: new Set(),
      context,
      nameElement: anchorElement(id, definition.render === 'markdown' ? [text(model.name)] : [codeOf(model.name)]),
      theme,
    },
    helpers,
  )

  node.tagName = 'div'
  node.properties = {
    ...block.properties,
    className: helpers.mergeClassNames(...(block.properties.className as string[]), 'vl-md-entry--standalone'),
    dataDirective: 'entry',
    ...(getStringOrUndefined(node.properties.dataPalette) ? { dataPalette: node.properties.dataPalette } : {}),
    dataVlLayout: 'entry',
  }
  applyDirectivePalette(node, config)
  node.children = block.children

  helpers.recordEntries([toDocEntry(entry, id, {})], place)
}
