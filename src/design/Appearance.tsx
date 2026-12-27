import {useCallback,useEffect,useLayoutEffect,useState} from 'react'
import {Check} from 'lucide-react'
import {account} from '../storage'

const colors=[{id:'jade',label:'青岚',hint:'青绿色'},{id:'violet',label:'紫藤',hint:'紫色'}] as const
export type Color=(typeof colors)[number]['id']
export type PaletteProps={palette:Color;choose:(id:Color)=>void}
export type Appearance=PaletteProps & {scene:boolean;illustrate:(on:boolean)=>void}

// Keep these browser preferences independent of the versioned learning database and backups.
function preference(key:string){
  try{return localStorage.getItem(key)}catch{return null}
}
function remember(key:string,value:string){
  try{localStorage.setItem(key,value)}catch{ /* The host may restrict browser storage. */ }
}
export function useAppearance(theme:'light'|'dark'|'system'='system'){
  const key='studyloop-appearance:'+ (account || 'local') + ':'
  const paletteKey=key+'palette', sceneKey=key+'scene'
  const [palette,setPalette]=useState<Color>(()=>preference(paletteKey)==='jade'?'jade':'violet')
  const [scene,setScene]=useState(()=>preference(sceneKey)!=='plain')
  const [systemDark,setSystemDark]=useState(()=>matchMedia('(prefers-color-scheme:dark)').matches)
  const dark=theme==='dark'||(theme==='system'&&systemDark)
  const choose=useCallback((next:Color)=>{setPalette(next);remember(paletteKey,next)},[paletteKey])
  const illustrate=useCallback((on:boolean)=>{setScene(on);remember(sceneKey,on?'lake':'plain')},[sceneKey])
  useEffect(()=>{
    const media=matchMedia('(prefers-color-scheme:dark)')
    const update=()=>setSystemDark(media.matches)
    const sync=(event:StorageEvent)=>{
      if(event.key===paletteKey||event.key===null)setPalette(preference(paletteKey)==='jade'?'jade':'violet')
      if(event.key===sceneKey||event.key===null)setScene(preference(sceneKey)!=='plain')
    }
    update()
    media.addEventListener('change',update)
    window.addEventListener('storage',sync)
    return ()=>{media.removeEventListener('change',update);window.removeEventListener('storage',sync)}
  },[sceneKey,paletteKey])
  useLayoutEffect(()=>{
    const root=document.documentElement
    root.dataset.look='mist'
    root.dataset.palette=palette
    root.dataset.theme=theme
    const icon=document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if(icon){
      const file=palette==='violet'?'./favicon.svg':'./jade.svg'
      if(icon.getAttribute('href')!==file)icon.setAttribute('href',file)
    }
    const bar=document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if(bar)bar.content=getComputedStyle(root).backgroundColor
  },[theme,palette,dark])
  return {palette,choose,scene,illustrate,dark}
}

export function Swatches({palette,choose,full=false}:PaletteProps&{full?:boolean}){
  return <div className={full?'mode-options palette-prefs':'swatches'} role="radiogroup" aria-label={full?'配色方案':'切换配色'}>
    {colors.map(c=><label key={c.id} data-swatch={c.id} title={c.label+' · '+c.hint} className={palette===c.id?'on':''}>
      <input type="radio" name={full?'prefs-color':'header-color'} value={c.id} checked={palette===c.id}
        aria-label={c.label+(full?'方案':'配色')} onChange={()=>choose(c.id)}/>
      <span className="paint" aria-hidden="true">{palette===c.id&&<Check size={11} strokeWidth={3.2}/>}</span>
      {full?<strong>{c.label}</strong>:<span className="room-color-name">{c.label}</span>}
    </label>)}
  </div>
}
export function Mark(){
  return <><svg className="loop-symbol" width="43" height="37" viewBox="0 0 46 40" fill="none" aria-hidden="true">
    <path d="M22.7 18.9C17 11 14.2 8.4 9.6 9.8c-6.9 2.1-8.3 13-2 17.3 4.4 3 9.9 1 15.1-8.2C28.3 9.4 33 7.2 38 10.4c6.3 4.2 5.5 14.6-1 17.3-5.1 2.1-8.5-.3-14.3-8.8Z" stroke="var(--primary)" strokeWidth="5.6"/>
    <path d="M7.6 27.1c4.4 3 9.9 1 15.1-8.2C28.3 9.4 33 7.2 38 10.4" stroke="var(--loop-tip)" strokeLinecap="round" strokeWidth="5.6"/>
  </svg><span>StudyLoop</span></>
}
