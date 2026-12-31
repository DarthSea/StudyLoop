// Run inside the browser, including the embedded panel. Check the actual rendered
// colors after Vite transforms and the fonts loaded from local assets or data URLs.
export async function visualChecks(){
  const root=document.documentElement
  const {palette,scheme}=root.dataset
  const issues=new Set()
  for(const family of ['InterVariable','JetBrainsMonoVariable']){
    const faces=await document.fonts.load('550 16px "'+family+'"','StudyLoop 012345')
    if(!faces.length||faces.some(f=>f.status!=='loaded'))issues.add('missing '+family)
  }
  await document.fonts.ready
  // A palette switch can leave the old and new inks blended for one transition.
  const transitions=document.getAnimations().filter(a=>a instanceof CSSTransition)
  await Promise.allSettled(transitions.map(a=>a.finished))
  const style=getComputedStyle(root)
  if(style.fontSynthesisWeight!=='none'||!style.fontFamily.startsWith('InterVariable')||
    !/Noto Sans SC.*Microsoft YaHei/.test(style.fontFamily))issues.add('unexpected font stack '+style.fontFamily)
  const dark=scheme==='dark'
  const primary=dark?'rgb(41, 151, 255)':'rgb(0, 113, 227)'
  const foreground=dark?'rgb(4, 16, 31)':'rgb(255, 255, 255)'
  const backgrounds={
    neutral:['rgb(247, 249, 252)','rgb(13, 16, 21)'],
    white:['rgb(255, 255, 255)','rgb(17, 21, 28)'],
    black:['rgb(248, 250, 252)','rgb(8, 10, 14)']
  }
  if(style.backgroundColor!==backgrounds[palette][Number(dark)])issues.add('canvas '+style.backgroundColor)
  if(root.scrollWidth>innerWidth)issues.add('overflow '+root.scrollWidth+' > '+innerWidth)

  const checked=new Set()
  // Normalize computed CSS Color 4 values through the browser, including color-mix().
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  function checkColor(value,selector){
    if(!value||checked.has(value)||!CSS.supports('color',value))return
    checked.add(value)
    ctx.clearRect(0,0,1,1)
    ctx.fillStyle=value
    ctx.fillRect(0,0,1,1)
    const [r,g,b,a]=ctx.getImageData(0,0,1,1).data
    const max=Math.max(r,g,b),d=max-Math.min(r,g,b)
    if(!a||!d)return
    const hue=(360+60*(max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d))%360
    if(hue>=255&&hue<=325)issues.add('purple '+selector+' '+value)
  }
  for(const el of document.querySelectorAll('.app *')){
    if(!el.getClientRects().length||el.closest('.sr-only,[inert],.katex'))continue
    const css=getComputedStyle(el)
    if(css.visibility==='hidden'||css.opacity==='0')continue
    const selector=el.tagName.toLowerCase()+'.'+[...el.classList].join('.')
    for(const key of ['color','backgroundColor','borderTopColor','borderLeftColor','fill','stroke','stopColor'])checkColor(css[key],selector)
    if(el.matches('button,label,input,select,textarea,h1,h2,h3,kbd,.page-title,.card,.badge,.u014-tag,.u092-ch,.u015-opt,.u039-tabs,.u046-pal,.u435-t,.paper-row,.pill,.folio-cloth,dialog')){
      for(const corner of ['TopLeft','TopRight','BottomLeft','BottomRight']){
        if(parseFloat(css['border'+corner+'Radius'])>6&&!el.matches('input[type=radio]'))issues.add('radius '+selector)
      }
    }
    if(el.matches('.card,.page-title,.heading-scene,.room-lead,.paper-row,.exam-pane,.exam-spread,.room-heading,.file-row,.at-node,.metric,.study-counts,.katex-display')&&css.backgroundImage.includes('gradient('))
      issues.add('decorative gradient '+selector)
    if(el.matches('h1,h2,.folio-name,.u014-head b,.u031-h')&&!el.closest('.markdown')){
      const spacing=(parseFloat(css.letterSpacing)||0)/parseFloat(css.fontSize)
      if(spacing<-.0081||spacing>.0051||Number(css.fontWeight)>600)issues.add('heading '+selector+' '+css.letterSpacing+' '+css.fontWeight)
    }
    if(el.matches('.btn.primary,.at-btn.fill')&&!el.matches(':hover,:disabled')&&!el.closest('.topbar,.sidebar')){
      if(css.backgroundColor!==primary||css.color!==foreground)issues.add('primary '+selector+' '+css.backgroundColor+' / '+css.color)
    }
    if(el.matches('.folio-cloth')){
      const rgb=css.backgroundColor.match(/\d+/g).map(Number)
      if(dark?Math.max(...rgb)>95:Math.min(...rgb)<215)issues.add('book '+css.backgroundColor)
    }
  }
  return [...issues]
}
