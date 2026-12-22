(() => {
  const root = document.documentElement
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const candidates = 'section, [data-reveal], [data-reveal-grid] > *, .opblock-tag-section'
  let seen = new WeakSet()
  const animations = new Set()
  let frame = 0
  let main
  let progress
  let brand
  let brandEntered = false
  let parallax
  let pointer
  let pressedCard

  const observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const target = entry.target
      if (!target.isConnected || entry.isIntersecting) observer.unobserve(target)
      if (!target.isConnected || !entry.isIntersecting || reduced?.matches || target.matches(':focus-within')) continue
      const group = target.parentElement
      const index = group?.hasAttribute('data-reveal-grid') ? Array.from(group.children).indexOf(target) : 0
      const delay = Math.min(4, index) * 36
      if (typeof target.animate !== 'function') {
        target.style.setProperty('--reveal-delay', `${delay}ms`)
        target.setAttribute('data-reveal-fallback', '')
        continue
      }
      const animation = target.animate(
        [{ opacity: 0.35, translate: '0 18px' }, { opacity: 1, translate: '0 0' }],
        { duration: 520, delay, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' },
      )
      animations.add(animation)
      animation.finished.catch(() => {}).finally(() => animations.delete(animation))
    }
  }) : null

  function observe(target) {
    if (!observer || reduced?.matches || seen.has(target) || target.closest('[data-no-reveal]')) return
    seen.add(target)
    const explicitlyAnimated = target.hasAttribute('data-reveal') || target.parentElement?.hasAttribute('data-reveal-grid')
    if (explicitlyAnimated || target.getBoundingClientRect().top >= innerHeight) observer.observe(target)
  }

  function scan(node) {
    if (!(node instanceof HTMLElement)) return
    if (node.matches(candidates)) observe(node)
    node.querySelectorAll(candidates).forEach(observe)
  }

  function render() {
    frame = 0
    const height = root.scrollHeight - innerHeight
    const amount = height > 0 ? Math.min(1, Math.max(0, scrollY / height)) : 0
    if (progress) root.style.setProperty('--site-scroll-progress', String(amount))
    if (reduced?.matches) return

    if (parallax) parallax.style.setProperty('--parallax-y', `${Math.min(900, Math.max(0, scrollY)) * .3}px`)
    if (!brand) return
    const rect = brand.getBoundingClientRect()
    if (rect.bottom <= 0 || rect.top >= innerHeight || !rect.width || !rect.height) return
    if (!brandEntered) {
      brandEntered = true
      if (!pointer) brand.setAttribute('data-brand-intro', '')
    }
    const clamp = (value) => Math.max(-1, Math.min(1, value))
    const scrollTilt = clamp((rect.top + rect.height / 2 - innerHeight / 2) / (innerHeight / 2))
    const x = pointer ? clamp((pointer.x - rect.left) / rect.width * 2 - 1) : -scrollTilt * .35
    const y = pointer ? clamp((pointer.y - rect.top) / rect.height * 2 - 1) : scrollTilt * .6
    brand.toggleAttribute('data-brand-interacting', Boolean(pointer))
    brand.style.setProperty('--brand-rx', `${-y * 22}deg`)
    brand.style.setProperty('--brand-ry', `${x * 30}deg`)
    brand.style.setProperty('--brand-x', `${(x + 1) * 50}%`)
    brand.style.setProperty('--brand-y', `${(y + 1) * 50}%`)
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render)
  }

  function findMotionElements() {
    const nextMain = document.querySelector('[data-scroll-root]')
    if (nextMain !== main) {
      observer?.disconnect()
      seen = new WeakSet()
      main = nextMain
      scan(main)
    }
    progress = document.querySelector('[data-scroll-progress]')
    const next = main?.querySelector('[data-motion-brand]')
    if (next !== brand) {
      pointer = undefined
      brandEntered = false
    }
    brand = next
    parallax = main?.querySelector('[data-motion-parallax]')
  }

  new MutationObserver((records) => {
    findMotionElements()
    for (const record of records) {
      if (!main?.contains(record.target)) continue
      record.addedNodes.forEach(scan)
      for (const removed of record.removedNodes) {
        if (!(removed instanceof HTMLElement) || removed.isConnected) continue
        observer?.unobserve(removed)
        removed.querySelectorAll(candidates).forEach((target) => observer?.unobserve(target))
      }
    }
    schedule()
  }).observe(document.body, { childList: true, subtree: true })

  function trackPointer(event) {
    brand?.removeAttribute('data-brand-intro')
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
    schedule()
  }

  function releasePointer() {
    pointer = undefined
    brand?.removeAttribute('data-brand-interacting')
    schedule()
  }

  function refreshMotion() {
    if (reduced?.matches) animations.forEach((animation) => animation.cancel())
    observer?.disconnect()
    seen = new WeakSet()
    scan(main)
    releasePointer()
  }

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' || !event.isPrimary || !(event.target instanceof Element)) return
    if (!reduced?.matches && brand?.contains(event.target)) trackPointer(event)
    const card = event.target.closest('.design-link-edge')
    if (card) {
      pressedCard?.element.removeAttribute('data-card-pressed')
      pressedCard = { id: event.pointerId, element: card }
      card.setAttribute('data-card-pressed', '')
    }
  })
  document.addEventListener('pointermove', (event) => {
    if (reduced?.matches || !brand) return
    const active = event.pointerType === 'mouse' ? brand.contains(event.target) : pointer?.id === event.pointerId
    if (active) trackPointer(event)
  })
  document.addEventListener('pointerout', (event) => {
    if (event.pointerType === 'mouse' && pointer?.id === event.pointerId &&
        brand?.contains(event.target) && !(event.relatedTarget instanceof Node && brand.contains(event.relatedTarget))) releasePointer()
  })
  function releaseContact(event) {
    if (pressedCard?.id === event.pointerId) {
      pressedCard.element.removeAttribute('data-card-pressed')
      pressedCard = undefined
    }
    if (pointer?.id === event.pointerId) releasePointer()
  }
  document.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'mouse') releaseContact(event)
  })
  document.addEventListener('pointercancel', releaseContact)
  document.addEventListener('focusin', (event) => {
    for (const animation of animations) {
      if (animation.effect?.target?.contains(event.target)) animation.cancel()
    }
  })
  if (reduced?.addEventListener) reduced.addEventListener('change', refreshMotion)
  else reduced?.addListener?.(refreshMotion)
  addEventListener('scroll', schedule, { passive: true })
  addEventListener('resize', schedule)
  addEventListener('beforeprint', () => animations.forEach((animation) => animation.cancel()))
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(document.body)
  findMotionElements()
  schedule()
})()
