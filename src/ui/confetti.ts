import styles from './confetti.module.css'
import { reducedMotion, token } from './motion'

/** A burst of confetti and coins from the centre of `origin`, which also gives a little hop. For rare, earned moments. */
export function confetti(origin: HTMLElement) {
  if (reducedMotion()) return
  const r = origin.getBoundingClientRect()
  const cx = r.left + r.width / 2
  const cy = r.top + r.height / 2
  const colors = [1, 2, 3, 4, 5, 6, 7].flatMap((n) => [token(`--card-${n}-c1`), token(`--card-${n}-c3`)])
  const layer = document.createElement('div')
  layer.className = styles.layer
  layer.setAttribute('aria-hidden', 'true')
  document.body.append(layer)
  origin.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 700, easing: 'cubic-bezier(.3,1.6,.5,1)' })
  let alive = 60
  for (let i = 0; i < 60; i++) {
    const p = document.createElement('i')
    const a = Math.random() * Math.PI * 2
    const v = 160 + Math.random() * 380
    const dx = Math.cos(a) * v
    const dy = Math.sin(a) * v - 180
    const rot = Math.random() * 720 - 360
    p.className = i % 3 === 0 ? styles.coin : styles.bit
    p.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]}`
    layer.append(p)
    p.animate(
      [
        { transform: 'translate(-50%,-50%) scale(.2)', opacity: 1, easing: 'cubic-bezier(.1,.8,.3,1)' },
        { transform: `translate(${dx}px,${dy}px) rotate(${rot}deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(.5,0,.9,.6)' },
        { transform: `translate(${dx * 1.3}px,${dy + 620}px) rotate(${rot * 2.2}deg)`, opacity: 0 },
      ],
      { duration: 1700 + Math.random() * 900 },
    ).onfinish = () => {
      if (--alive === 0) layer.remove()
    }
  }
}
