import {
  resolveFolioAIBlockRange,
  type FolioAIEditSnapshot
} from '@stll/folio-core/ai-edits'
import { buildCleanBlockText } from '@stll/folio-core/ai-edits/clean-text'
import type { Node as PMNode } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'

type FontFamily = {
  ascii: string
  hAnsi: string
  eastAsia: string
  cs: string
}

type TextPoint = {
  story: 'main'
  blockId: string
  offset: number
}

type FontOperation = {
  type: 'setRunProps'
  from: TextPoint
  to: TextPoint
  patch: { fontFamily: FontFamily }
  revision?: {
    id: number
    author: string
    date: string
  }
}

export interface FontOperationResult {
  operations: FontOperation[]
  unsupportedBlock: boolean
  unsupportedBoundary: boolean
}

let revisionCounter = 0

function nextRevisionId(): number {
  if (revisionCounter === 0) {
    const random = new Uint32Array(1)
    crypto.getRandomValues(random)
    revisionCounter = (random[0]! % 1_000_000_000) + 1
  }
  revisionCounter += 1
  return revisionCounter
}

function firstAtOrAfter(offsets: readonly number[], position: number): number {
  let low = 0
  let high = offsets.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (offsets[middle]! < position) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

function physicalOffsets(node: PMNode, blockFrom: number): number[] {
  const offsets: number[] = []
  let lastEnd = blockFrom + 1
  node.descendants((child, pos) => {
    if (child.isText && typeof child.text === 'string') {
      if (child.marks.some((mark) => mark.type.name === 'hidden')) {
        return false
      }
      const start = blockFrom + 1 + pos
      for (let index = 0; index < child.text.length; index += 1) {
        offsets.push(start + index)
      }
      lastEnd = start + child.text.length
      return false
    }
    if (child.isLeaf) {
      const start = blockFrom + 1 + pos
      offsets.push(start)
      lastEnd = start + child.nodeSize
      return false
    }
    return true
  })
  offsets.push(lastEnd)
  return offsets
}

function cutsBoundary(
  boundaries: readonly { from: number; to: number }[],
  from: number,
  to: number
): boolean {
  return boundaries.some((boundary) =>
    boundary.from < to &&
    boundary.to > from &&
    (from > boundary.from || to < boundary.to)
  )
}

/**
 * Convert a ProseMirror selection into canonical paragraph offsets. Canonical
 * positions count the physical paragraph text, including tracked-deletion
 * text, while snapshot block text is the clean saved view. Map through the
 * live paragraph's text nodes so a tracked deletion before the selection cannot
 * shift the formatting onto the wrong run. Structural boundaries still come
 * from Folio's clean view and are refused when the selection cuts one.
 */
export function buildFontOperations(
  view: EditorView,
  snapshot: FolioAIEditSnapshot,
  family: string,
  trackChanges: boolean,
  author: string
): FontOperationResult {
  const operations: FontOperation[] = []
  const selection = view.state.selection
  let unsupportedBlock = false
  let unsupportedBoundary = false
  if (selection.empty) {
    return { operations, unsupportedBlock, unsupportedBoundary }
  }

  for (const block of snapshot.blocks) {
    const anchor = snapshot.anchors[block.id]
    if (!anchor || selection.to <= anchor.from || selection.from >= anchor.to) {
      continue
    }
    if (/^(?:seq|blank)-/i.test(block.id)) {
      unsupportedBlock = true
      continue
    }
    const range = resolveFolioAIBlockRange({
      blockId: block.id,
      doc: view.state.doc,
      snapshot
    })
    if (!range) {
      unsupportedBlock = true
      continue
    }
    const node = view.state.doc.nodeAt(range.from)
    if (!node?.isTextblock) {
      unsupportedBlock = true
      continue
    }
    const clean = buildCleanBlockText(node, range.from, { fieldResults: 'text' })
    if (cutsBoundary(clean.structuralBoundaries, selection.from, selection.to)) {
      unsupportedBoundary = true
      continue
    }
    // Canonical run positions count the physical paragraph text: a tracked
    // deletion still occupies offsets in the document model even though the
    // clean view omits it. Mapping through clean offsets formatted the run
    // before the selection in exactly that case.
    const offsets = physicalOffsets(node, range.from)
    const start = firstAtOrAfter(offsets, selection.from)
    const end = firstAtOrAfter(offsets, selection.to)
    if (end <= start) {
      continue
    }
    const from: TextPoint = { story: 'main', blockId: block.id, offset: start }
    const to: TextPoint = { story: 'main', blockId: block.id, offset: end }
    operations.push({
      type: 'setRunProps',
      from,
      to,
      patch: {
        fontFamily: {
          ascii: family,
          hAnsi: family,
          eastAsia: family,
          cs: family
        }
      },
      ...(trackChanges
        ? {
            revision: {
              id: nextRevisionId(),
              author,
              date: new Date().toISOString()
            }
          }
        : {})
    })
  }

  return { operations, unsupportedBlock, unsupportedBoundary }
}
