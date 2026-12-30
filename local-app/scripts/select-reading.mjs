export async function selectText(page, id, p, phrase, part) {
  const line = page.locator('.paragraph[data-book="' + id + '"][data-p="' + p + '"]')
  await line.scrollIntoViewIfNeeded()
  await line.evaluate(
    (el, { phrase, part }) => {
      const at = el.textContent.indexOf(phrase)
      if (at < 0 || !phrase.includes(part)) throw Error('exercise changed')
      const start = at + phrase.indexOf(part),
        end = start + part.length
      const range = new Range()
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let i = 0
      while (walk.nextNode()) {
        const n = walk.currentNode,
          next = i + n.length
        if (start >= i && start < next) range.setStart(n, start - i)
        if (end > i && end <= next) range.setEnd(n, end - i)
        i = next
      }
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    },
    { phrase, part },
  )
  await page.locator('#detail').waitFor()
}
