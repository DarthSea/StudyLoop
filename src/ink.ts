import type { Ink } from './model'

export type Stroke = Ink['strokes'][number]
export type Paper = 'rule' | 'dot' | 'grid' | 'white'
export type Pen = { tool:'pen'|'eraser'|'hand'; color:Stroke['color']; size:number; paper:Paper }
export const paperWidth = 900
export const maxHeight = 3600
export const lineHeight = 45
export const eraserRadius = (scale:number) => Math.max(7,11*scale)
export const colors = {black:'#202635',blue:'#2458bd',red:'#be3a44'}
export const defaultPen: Pen = { tool:'pen',color:'black',size:2.6,paper:'rule' }

// One curve per sample, interpolating the pressure at each join. The live and
// exported versions use exactly the same paper coordinates and smoothing.
export function drawSegment(ctx:CanvasRenderingContext2D, stroke:Stroke, i:number, last=false) {
  const p=stroke.points
  const a=Math.max(0,i-3), b=Math.min(i+3,p.length-3)
  ctx.lineCap='round'
  ctx.strokeStyle=colors[stroke.color]
  ctx.lineWidth=stroke.size*(0.45+Math.min(1,p[i+2])*1.1)
  ctx.beginPath()
  ctx.moveTo((p[a]+p[i])/2,(p[a+1]+p[i+1])/2)
  if (last) ctx.lineTo(p[i]+0.001,p[i+1])
  else ctx.quadraticCurveTo(p[i],p[i+1],(p[i]+p[b])/2,(p[i+1]+p[b+1])/2)
  ctx.stroke()
}
export function paint(ctx:CanvasRenderingContext2D, strokes:Stroke[]) {
  for(const s of strokes) {
    for(let i=0;i<s.points.length;i+=3) drawSegment(ctx,s,i,i===s.points.length-3)
  }
}

// Distance to each line segment rather than only the sampled points: even a
// long straight pen stroke can be erased in its middle.
export function touches(s:Stroke, x:number, y:number, r:number) {
  const p=s.points, radius=(r+s.size/2)**2
  for(let i=0;i<p.length;i+=3) {
    const j=Math.max(0,i-3)
    const u=p[i]-p[j], v=p[i+1]-p[j+1]
    const a=x-p[j], b=y-p[j+1]
    const t=Math.max(0,Math.min(1,(a*u+b*v)/(u*u+v*v||1)))
    if((a-t*u)**2+(b-t*v)**2<=radius) return true
  }
  return false
}

// Export only ink on white, without guides or unused rows. Keep a safe margin
// even for a single dot, a tall proof, or a pen stroke touching the edge.
export function inkPng(sheet:Ink) {
  let left=paperWidth,right=0,top=sheet.height,bottom=0
  for(const s of sheet.strokes) for(let i=0;i<s.points.length;i+=3) {
    const x=s.points[i], y=s.points[i+1]
    left=Math.min(left,x); right=Math.max(right,x)
    top=Math.min(top,y); bottom=Math.max(bottom,y)
  }
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil((Math.max(140,right-left)+52)*2)
  canvas.height=Math.ceil((Math.max(32,bottom-top)+52)*2)
  const ctx=canvas.getContext('2d')
  if(!ctx) throw Error('此浏览器无法生成手写答案，请保留当前页面后重试。')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.scale(2,2)
  ctx.translate(26-left,26-top)
  paint(ctx,sheet.strokes)
  const dataUrl=canvas.toDataURL('image/png')
  canvas.width=canvas.height=0
  if (!dataUrl.startsWith('data:image/png;base64,') || dataUrl.length>28_000_000) throw Error('手写图过大，无法保存。请减少笔迹或分开上传。')
  return dataUrl
}
