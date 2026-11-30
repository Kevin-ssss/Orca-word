import { useEffect } from 'react'
import type { Language } from '../native/types'

const ENGLISH_LABELS: Record<string, string> = {
  'Add comment': '添加批注',
  Comments: '批注',
  'Insert column to the left': '在左侧插入列',
  'Insert column to the right': '在右侧插入列',
  'Insert column left': '在左侧插入列',
  'Insert column right': '在右侧插入列',
  'Insert row above': '在上方插入行',
  'Insert row below': '在下方插入行',
  'Add row above': '在上方插入行',
  'Add row below': '在下方插入行',
  'Delete column': '删除列',
  'Delete row': '删除行',
  'Delete table': '删除表格',
  'Merge cells': '合并单元格',
  'Split cell': '拆分单元格',
  'Table properties': '表格属性',
  'Formatting toolbar': '格式工具栏',
  'More formatting': '更多格式设置',
  'Toggle Track Changes': '切换修订'
}

const CHINESE_LABELS = Object.fromEntries(
  Object.entries(ENGLISH_LABELS).map(([english, chinese]) => [chinese, english])
)

/**
 * Folio leaves a few overlay titles and aria labels in English even when its
 * message catalog is Chinese. Keep those attributes in the same language as
 * the editor without forking the package.
 */
export function useFolioAttributeText(language: Language) {
  useEffect(() => {
    const labels = language === 'zh-CN' ? ENGLISH_LABELS : CHINESE_LABELS
    const pending = new Set<Element>()
    let frame = 0

    const translate = (element: Element) => {
      if (!(element instanceof HTMLElement)) {
        return
      }
      for (const attribute of ['title', 'aria-label'] as const) {
        const value = element.getAttribute(attribute)
        const translated = value ? labels[value] : undefined
        if (translated) {
          element.setAttribute(attribute, translated)
        }
      }
    }

    const collect = (root: Element) => {
      pending.add(root)
      for (const element of root.querySelectorAll('[title], [aria-label]')) {
        pending.add(element)
      }
    }

    const apply = () => {
      frame = 0
      for (const element of pending) {
        if (element.isConnected) {
          translate(element)
        }
      }
      pending.clear()
    }

    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(apply)
      }
    }

    for (const element of document.querySelectorAll('[title], [aria-label]')) {
      translate(element)
    }
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes' && record.target instanceof Element) {
          pending.add(record.target)
        }
        for (const node of record.addedNodes) {
          if (node instanceof Element) {
            collect(node)
          }
        }
      }
      if (pending.size > 0) {
        schedule()
      }
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['title', 'aria-label']
    })
    return () => {
      observer.disconnect()
      if (frame !== 0) {
        cancelAnimationFrame(frame)
      }
      pending.clear()
    }
  }, [language])
}
