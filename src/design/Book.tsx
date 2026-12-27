import {memo,useId} from 'react'
import {bind,type Motif} from './Bindings'
import {bindingTone} from '../studio/Volumes'
import {Engraving} from './Engravings'
import type {Scope} from '../model'
import './book.css'

function glyphWidth(s:string){
  if(/[MW@]/.test(s))return 1
  if(/[A-Z]/.test(s))return .78
  if(/[\u0000-\u007f]/.test(s))return .57
  return 1
}
function lettering(name:string){
  const chars=Array.from(name)
  const width=chars.reduce((sum,c)=>sum+glyphWidth(c),0)
  if(width<=7.3)return {size:Math.min(26,138/Math.max(1,width)),lines:[name]}
  const max=Math.min(8.1,Math.ceil(width/2))
  const lines:string[]=[]
  let n=0,s=''
  for(const ch of chars){
    if(n+glyphWidth(ch)>max+.01){
      if(lines.length){s=Array.from(s).slice(0,-1).join('')+'…';break}
      lines.push(s.trim());s='';n=0
    }
    n+=glyphWidth(ch)
    s+=ch
  }
  return {size:Math.min(21,137/max),lines:[...lines,s.trim()]}
}

// Separate etched marks keep the smallest spines readable in dense lists.
function Stamp({motif}:{motif:Motif}){
  return <g transform="translate(18 28)" fill="none" stroke="currentColor" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M24 0h112M24 170h112" opacity=".65"/>
    {motif==='graph'?<>
      <path d="M80 32l53 38-20 63H47L27 70Z M80 32l33 101-86-63h106l-86 63Z"/>
      {[[80,32],[133,70],[113,133],[47,133],[27,70]].map(([x,y])=><circle key={x} cx={x} cy={y} r="7" fill="currentColor"/>)}
    </>:motif==='tree'?<>
      <path d="M80 38v22m-35 20V60h70v20m-70 0v23m70-23v23m-92 25v-25h44v25m26 0v-25h44v25"/>
      {[[80,38],[45,80],[115,80],[23,128],[67,128],[93,128],[137,128]].map(([x,y])=><circle key={x} cx={x} cy={y} r="8.5" fill="currentColor"/>)}
    </>:motif==='logic'?<path d="M24 70h25M24 100h25M49 49h25a36 36 0 0 1 0 72H49ZM110 85h29M23 52V35h34v17M100 136h36v-17"/>:
    motif==='chip'?<path d="M24 63l56-30 56 30-56 30ZM24 86l56 30 56-30M24 109l56 30 56-30M60 63l20-11 20 11-20 11Z"/>:
    motif==='nets'?<>
      <path d="M34 57L80 35l47 50L80 135 34 57l46 28-46 28 46 22M34 113l46-78M80 85h47"/>
      {[[34,57],[34,113],[80,35],[80,85],[80,135],[127,85]].map(([x,y])=><circle key={x+'-'+y} cx={x} cy={y} r="8" fill="currentColor"/>)}
    </>:motif==='wave'?<path d="M23 97h113M59 33v102M24 128C72 128 60 41 90 41s12 82 45 63"/>:
    <g strokeWidth="3"><circle cx="80" cy="85" r="48"/><path d="M32 85l48-48 48 48-48 48ZM32 85h96M80 37v96"/><circle cx="80" cy="85" r="22"/></g>}
  </g>
}
type BookProps={subject:Scope;ordinal:number;small?:boolean}
export const Book=memo(function Book({subject,ordinal,small=false}:BookProps){
  const id=useId()
  const {title,subtitle,motif,hue,number}=bind(subject,ordinal)
  const {lines,size}=lettering(title)
  const ref=(type:string)=>'url(#'+id+type+')'
  return <svg data-cloth={bindingTone(subject,ordinal)} className={'bound-volume ink-'+hue+(small?' reduced-volume':'')} viewBox="0 0 184 250" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id+'back'}>
        <stop stopColor="#101021" stopOpacity=".27"/><stop offset=".027" stopColor="#fff" stopOpacity=".2"/>
        <stop offset=".063" stopColor="#fff" stopOpacity=".08"/><stop offset=".077" stopColor="#100822" stopOpacity=".21"/>
        <stop offset=".087" stopColor="#100822" stopOpacity=".025"/><stop offset=".095" stopColor="#fff" stopOpacity=".16"/>
        <stop offset=".105" stopColor="#fff" stopOpacity="0"/><stop offset=".984" stopColor="#fff" stopOpacity="0"/>
        <stop offset="1" stopColor="#180e21" stopOpacity=".12"/>
      </linearGradient>
      {!small&&<>
        <linearGradient id={id+'dye'} x2=".35" y2="1">
          <stop stopColor="var(--cloth)"/><stop offset=".9" stopColor="var(--shade)"/>
        </linearGradient>
        <pattern id={id+'weft'} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0v4M2 0v4M0 1h4M0 3h4" stroke="#fff" strokeOpacity=".25" strokeWidth=".62"/>
          <path d="M0 2h4M1 0v4" stroke="#201419" strokeOpacity=".18" strokeWidth=".54"/>
        </pattern>
        <clipPath id={id+'crop'}><rect x="3" y="1" width="177" height="237" rx="4"/></clipPath>
      </>}
    </defs>
    <rect x="2" y="8" width="178" height="239" rx="5" fill="var(--rim)"/>
    <path d="M7 228H179Q176 236 178 244H8Q4 243 7 228Z" fill="#efe9de" stroke="var(--rim)" strokeWidth="1"/>
    <path d="M9 241H176M9 243H177" stroke="#9b8e7d" strokeOpacity=".58" strokeWidth=".66"/>
    <rect x="2" y="1" width="178" height="237" rx="4.5" fill={small?'var(--cloth)':ref('dye')} stroke="var(--rim)" strokeWidth=".85"/>
    {small?<Stamp motif={motif}/>:<>
      <g clipPath={'url(#'+id+'crop)'}>
        <Engraving motif={motif}/>
        <rect x="2" y="1" width="178" height="238" fill={ref('weft')} opacity=".53"/>
      </g>
      <g fill="currentColor">
        <g transform="translate(24 14)" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M10 6C6-1 0 0 0 6s6 6 10 0 10-6 10 0-6 6-10 0Z"/>
        </g>
        <text x="49" y="23.4" fontSize="9.7" fontWeight="650" letterSpacing=".85">StudyLoop</text>
        <text x="166" y="24" textAnchor="end" fontSize="13" fontFamily="Georgia,serif" letterSpacing=".85">{number}</text>
        <path d="M24 32h142" fill="none" stroke="currentColor" strokeOpacity=".57" strokeWidth=".82"/>
        {lines.map((s,i)=><text key={i} x="23.5" y={lines.length>1?57+i*24:65} fontSize={size} fontWeight="bold"
          letterSpacing={size>=25?1.1:0} fontFamily="var(--book-font)">{s}</text>)}
        {subtitle&&lines.length===1&&<text x="25" y="83" fontFamily="Georgia, 'Times New Roman', serif" fontSize="11.8" letterSpacing=".16">{subtitle}</text>}
      </g>
    </>}
    <rect x="2" y="1" width="178" height="237" rx="4.5" fill={ref('back')}/>
    <path d="M5 236.2H177" stroke="var(--rim)" strokeOpacity=".48" strokeWidth="1.8"/>
    <path d="M6 3H176" stroke="#fff" strokeOpacity=".26" strokeWidth="1.3"/>
  </svg>
})
