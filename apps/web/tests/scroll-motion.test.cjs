/** @jest-environment jsdom */

const { readFileSync } = require('node:fs')

test('brand tilt follows mouse and touch after the page shell is replaced', async () => {
  const matchMedia = window.matchMedia
  const shell = () => {
    document.body.innerHTML = '<div data-scroll-progress></div><main data-scroll-root><div data-motion-brand></div></main>'
    const brand = document.querySelector('[data-motion-brand]')
    brand.getBoundingClientRect = () => ({ top: 100, bottom: 300, left: 100, width: 600, height: 200 })
    return brand
  }
  const pointer = (target, name, x, y, kind, id) => {
    const event = new MouseEvent(name, { clientX: x, clientY: y, bubbles: true })
    Object.defineProperties(event, {
      pointerType: { value: kind }, pointerId: { value: id }, isPrimary: { value: true },
    })
    target.dispatchEvent(event)
  }
  jest.useFakeTimers()
  window.matchMedia = () => ({ matches: false, addEventListener() {} })
  try {
    const before = shell()
    window.eval(readFileSync(require.resolve('../public/scroll-motion.js'), 'utf8'))
    pointer(before, 'pointermove', 700, 200, 'mouse', 1)
    await jest.advanceTimersByTimeAsync(32)
    expect(before.style.getPropertyValue('--brand-ry')).toBe('30deg')
    expect(before.hasAttribute('data-brand-interacting')).toBe(true)

    const after = shell()
    await Promise.resolve()
    pointer(after, 'pointermove', 100, 200, 'mouse', 1)
    await jest.advanceTimersByTimeAsync(32)
    expect(after.style.getPropertyValue('--brand-ry')).toBe('-30deg')

    pointer(after, 'pointerdown', 500, 200, 'touch', 2)
    pointer(after, 'pointermove', 700, 200, 'touch', 2)
    await jest.advanceTimersByTimeAsync(32)
    expect(after.style.getPropertyValue('--brand-ry')).toBe('30deg')
    pointer(after, 'pointercancel', 700, 200, 'touch', 2)
    expect(after.hasAttribute('data-brand-interacting')).toBe(false)
  } finally {
    document.body.replaceChildren()
    window.matchMedia = matchMedia
    jest.useRealTimers()
  }
})
