/** @jest-environment jsdom */

const { readFileSync } = require('node:fs')

test('brand tilt and visible card reveals follow the motion preference after replacing the page shell', async () => {
  const matchMedia = window.matchMedia
  const intersectionObserver = window.IntersectionObserver
  let onMotionChange
  let onIntersection
  const media = { matches: false, addEventListener(type, listener) { onMotionChange = listener } }
  const observed = new Set()
  window.IntersectionObserver = class {
    constructor(listener) { onIntersection = listener }
    observe(target) { observed.add(target) }
    unobserve(target) { observed.delete(target) }
    disconnect() { observed.clear() }
  }
  const shell = () => {
    document.body.innerHTML = '<div data-scroll-progress></div><main data-scroll-root><div data-motion-brand></div><ul data-reveal-grid><li><a class="design-link-edge" href="/matches">Card</a></li></ul></main>'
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
  window.matchMedia = () => media
  try {
    const before = shell()
    window.eval(readFileSync(require.resolve('../public/scroll-motion.js'), 'utf8'))
    await jest.advanceTimersByTimeAsync(32)
    expect(before.hasAttribute('data-brand-intro')).toBe(true)
    const card = document.querySelector('li')
    expect(observed.has(card)).toBe(true)
    onIntersection([{ target: card, isIntersecting: true }])
    expect(card.hasAttribute('data-reveal-fallback')).toBe(true)

    pointer(before, 'pointermove', 700, 200, 'mouse', 1)
    await jest.advanceTimersByTimeAsync(32)
    expect(before.style.getPropertyValue('--brand-ry')).toBe('30deg')
    expect(before.hasAttribute('data-brand-interacting')).toBe(true)
    expect(before.hasAttribute('data-brand-intro')).toBe(false)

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
    const link = document.querySelector('.design-link-edge')
    pointer(link, 'pointerdown', 100, 200, 'touch', 3)
    expect(link.hasAttribute('data-card-pressed')).toBe(true)
    pointer(link, 'pointercancel', 100, 200, 'touch', 3)
    expect(link.hasAttribute('data-card-pressed')).toBe(false)

    media.matches = true
    onMotionChange()
    const previousTilt = after.style.getPropertyValue('--brand-ry')
    pointer(after, 'pointermove', 700, 200, 'mouse', 1)
    await jest.advanceTimersByTimeAsync(32)
    expect(after.style.getPropertyValue('--brand-ry')).toBe(previousTilt)
    expect(after.hasAttribute('data-brand-interacting')).toBe(false)
    expect(observed.size).toBe(0)

    media.matches = false
    onMotionChange()
    pointer(after, 'pointermove', 100, 200, 'mouse', 1)
    await jest.advanceTimersByTimeAsync(32)
    expect(after.style.getPropertyValue('--brand-ry')).toBe('-30deg')
    expect(after.hasAttribute('data-brand-interacting')).toBe(true)
    expect(observed.has(document.querySelector('li'))).toBe(true)
  } finally {
    document.body.replaceChildren()
    window.IntersectionObserver = intersectionObserver
    window.matchMedia = matchMedia
    jest.useRealTimers()
  }
})
