import type { PointListItem } from '../lib/points'
export type Peak = PointListItem & { angle: number; h: number }
export function position(list: PointListItem[]): Peak[] {
  return [...new Map(list.map((p) => [p.id, p])).values()]
    .sort((a, b) => b.count - a.count)
    .map((p, i) => ({
      ...p,
      angle: i * 2.39996,
      h: p.count ? 0.055 + 0.925 * Math.pow(p.count / Math.max(1, ...list.map((q) => q.count)), 0.49) : 0,
    }))
}
export const tier = (n: number) => (n >= 160 ? '山顶' : n >= 40 ? '山腰' : n ? '山脚' : '暂无命中')
export function surface(h: number, angle: number, rotation: number) {
  const s = Math.sin,
    c = Math.cos
  const ridge =
    0.045 * s(angle * 7 + h * 2) +
    0.026 * c(angle * 13 - h * 3) +
    0.018 * s(angle * 23 + h * 5) +
    0.012 * c(43 * angle - h * 5)
  const radius = (0.076 + 0.924 * Math.pow(1 - h, 1.52)) * (1 + ridge + 0.03 * s(angle * 3))
  const z = radius * c(angle + rotation)
  return { x: radius * s(angle + rotation), y: -0.72 * h + z * 0.28 + ridge * (0.012 + 0.04 * h), z }
}
// Draw the back slopes first. Each ring is an equal height contour.
export function render(
  canvas: HTMLCanvasElement,
  rotation: number,
  zoom: number,
  small: boolean,
  white: Set<string>,
  peaks: Peak[],
  lift: number,
) {
  const w = canvas.clientWidth,
    H = canvas.clientHeight
  if (!w || !H) return
  const scale = Math.min(w * 0.455, H * 0.83) * zoom,
    base = H * 0.677 + lift * scale
  const dpr = Math.min(devicePixelRatio, 2)
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(H * dpr)
  }
  const g = canvas.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, H)
  const project = (h: number, a: number) => {
    const v = surface(h, a, rotation)
    return { x: w / 2 + v.x * scale, y: base + v.y * scale, z: v.z }
  }
  const steps = small ? 16 : 42,
    N = small ? 64 : 96
  // The base rings give rotation and height a stable visual reference.
  for (const radius of [1.04, 1.12]) {
    g.beginPath()
    g.ellipse(w / 2, base, scale * radius, scale * 0.28 * radius, 0, 0, Math.PI * 2)
    g.strokeStyle = '#bdd6dd50'
    g.lineWidth = 0.8
    g.setLineDash(radius > 1.05 ? [2, 5] : [])
    g.stroke()
  }
  g.setLineDash([])
  const ring = (h: number) => Array.from({ length: N + 1 }, (_, i) => project(h, (i * 2 * Math.PI) / N))
  let prev = ring(0)
  for (let k = 1; k <= steps; k++) {
    const h = k / steps,
      cur = ring(h)
    for (let i = 0; i < N; i++) {
      const a = prev[i],
        b = prev[i + 1],
        c = cur[i + 1],
        d = cur[i]
      const light = Math.max(-1, Math.min(1, (((a.y - b.y) * N) / scale) * 0.75 - (0.52 * a.x) / w))
      const snow =
        white.size &&
        peaks.some(
          (p) =>
            white.has(p.id) &&
            p.count &&
            Math.abs(h - p.h) < 0.086 &&
            Math.cos((i * 2 * Math.PI) / N - p.angle) > 0.79,
        )
      const l = snow
        ? 90
        : 17 +
          22 * h +
          light * 10 +
          Math.max(0, h - 0.48) * 36 +
          (h > 0.54 + Math.sin(i * 0.37) * 0.048 ? 9 : 0)
      g.beginPath()
      g.moveTo(a.x, a.y)
      g.lineTo(b.x, b.y)
      g.lineTo(c.x, c.y)
      g.lineTo(d.x, d.y)
      g.closePath()
      g.fillStyle = 'hsl(' + (201 - h * 15) + ' 16% ' + l + '%)'
      g.strokeStyle = g.fillStyle
      g.lineWidth = 1
      g.stroke()
      g.fill()
      if (!small && i % 4 === 0) {
        g.beginPath()
        g.moveTo(a.x, a.y)
        g.lineTo(d.x, d.y)
        g.strokeStyle = 'rgba(221,238,232,.13)'
        g.lineWidth = 0.65
        g.stroke()
      }
    }
    g.beginPath()
    for (const p of cur) g.lineTo(p.x, p.y)
    g.lineWidth = small ? 0.72 : k % 5 === 0 ? 1.2 : 0.7
    g.strokeStyle = small ? '#ddede9bb' : k % 5 === 0 ? '#d5e7dfb0' : '#d8e4db69'
    g.stroke()
    prev = cur
  }
  // Repaint the visible front arcs after filling the triangles, so higher rings
  // do not erase contours on the near slope.
  const top = ring(1)
  g.beginPath()
  for (const p of top) g.lineTo(p.x, p.y)
  g.fillStyle = '#829492'
  g.fill()
  for (let k = 0; k <= steps; k++) {
    const h = k / steps
    g.beginPath()
    for (let j = 0; j <= N / 2; j++) {
      const p = project(h, Math.PI * ((2 * j) / N - 0.5) - rotation)
      g.lineTo(p.x, p.y)
    }
    g.strokeStyle = k % 5 === 0 ? '#e0eeead6' : '#d6ede780'
    g.lineWidth = small ? 0.55 : k % 5 === 0 ? 1.15 : 0.68
    g.stroke()
  }

  return peaks.map((p) => ({ ...project(p.h, p.angle), p }))
}
