// 静态插画。按同一组山脊和岸线绘制日景与夜景，水面留白给小船。
import {memo} from 'react'

type Pt=[number,number]
function random(seed:number){
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
}
const rng=random(5026)
const round=(n:number)=>+n.toFixed(2)
function ridge(points:Pt[],rough=.13):Pt[]{
  const path:Pt[]=[points[0]]
  function section(a:Pt,b:Pt){
    const dx=b[0]-a[0]
    if(dx<1.75){path.push(b);return}
    const t=.4+.2*rng()
    const mid:Pt=[round(a[0]+dx*t),round(a[1]+(b[1]-a[1])*t+(rng()-.5)*rough*Math.min(dx,54))]
    section(a,mid);section(mid,b)
  }
  points.slice(1).forEach((p,i)=>section(points[i],p))
  return path
}
function land(points:Pt[],floor:number){
  return 'M'+points.join('L')+'L'+points.at(-1)![0]+' '+floor+'H'+points[0][0]+'Z'
}
function tree(x:number,base:number,h:number){
  const start=base-h,lean=(rng()-.5)*h*.095,spread=.08+rng()*.16
  let left='',right=''
  for(let k=1;k<=17;k++){
    const t=k/19, cx=x+lean*(1-t),y=start+t*h
    const w=spread*h*(.1+t*.86)
    const l=round(cx-(.44+.58*rng())*w),r=round(cx+(.44+.58*rng())*w)
    left+= 'L'+l+' '+round(y+rng()*h*.08)+' '+round(cx-w*.32)+' '+round(y-h*.026)
    right='L'+round(cx+w*.36)+' '+round(y-h*.04)+' '+r+' '+round(y+rng()*h*.08)+right
  }
  return 'M'+round(x+lean)+' '+round(start)+left+'L'+round(x-h*.014)+' '+round(base+1)+'H'+round(x+h*.012)+right+'Z'
}
function forest(points:Pt[],height:number,step:number,from:number,to:number){
  let out='',x=from
  for(const [px,y] of points){
    if(px<x||px>to)continue
    const h=(.24+.76*Math.pow(rng(),2))*height
    out+=tree(px,y+1,h)
    x=px+(.35+.95*rng())*step
  }
  return out
}
const distant=ridge([[0,154],[300,144],[385,120],[443,138],[507,109],[532,114],[572,91],[608,105],[631,98],[665,114],[703,129],[739,117],[771,130],[858,100],[901,113],[1000,64],[1100,78]])
const east=ridge([[507,180],[612,150],[666,158],[723,142],[752,132],[802,109],[849,87],[874,91],[943,51],[975,67],[1008,60],[1052,86],[1100,59]],.16)
const west=ridge([[0,166],[117,130],[183,121],[233,136],[278,117],[310,129],[368,111],[411,124],[431,123],[480,141],[523,136],[572,149],[604,151],[687,172],[728,180]],.15)
const back=ridge([[653,184],[721,167],[783,160],[831,145],[863,132],[910,121],[950,101],[979,111],[1017,103],[1100,64]],.12)
const low=ridge([[0,184],[260,136],[310,142],[358,156],[404,145],[472,160],[497,170],[544,173],[590,191],[642,195]],.09)
const bank=ridge([[752,199],[776,195],[820,194],[841,187],[868,183],[891,163],[920,159],[974,139],[1021,142],[1100,91]],.11)
const bankPines=forest(bank,14,2.3,778,1100)
const westPines=forest(low,8,2.7,304,582)
const woods=ridge([[840,232],[860,225],[890,226],[914,218],[945,201],[978,193],[1005,177],[1037,173],[1100,149]],.16)
const tip=ridge([[893,243],[944,232],[968,227],[1008,225],[1059,195],[1100,186]])
const farTrees=forest(woods,40,3.3,866,1100)
const pines=forest(tip,51,4.3,927,1100)+tree(990,228,65)+tree(1040,212,110)+tree(1065,207,84)+tree(1095,198,132)+tree(1019,221,71)
const shore=ridge([[0,194],[307,190],[355,177],[401,191],[457,190],[487,198],[516,201],[549,201],[568,207]],.13)
const shoreTrees=forest(shore,26,3.3,313,550)
const reeds=tree(518,208,19)+tree(529,208,28)+tree(534,208,16)+tree(540,208,21)+tree(555,208,11)
const glints=Array.from({length:118},()=>{
  const x=340+rng()*760,y=186+rng()*114,w=5+rng()*rng()*88
  return 'M'+round(x)+' '+round(y)+'q'+round(w*.55)+' '+round(rng()*1.3-.65)+' '+round(w)+' 0q'+round(-w/2)+' '+round(rng()+.25)+' '+round(-w)+' 0Z'
}).join('')
const warm=Array.from({length:40},()=>{
  const y=183+rng()*72
  const x=805+(rng()-.5)*(y-164)*1.45,w=3+rng()*18
  return 'M'+round(x-w/2)+' '+round(y)+'h'+round(w)
}).join('')
const stars=Array.from({length:28},(_,i)=><circle key={i} cx={300+rng()*800} cy={rng()*120} r={rng()*.75+.35} opacity={rng()*.56+.24}/>)
const staticScenery=(
  <svg viewBox="0 0 1100 310" preserveAspectRatio="xMaxYMid slice" className="lake" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="far" x2="0" y2="1">
        <stop stopColor="var(--m1)"/><stop offset="1" stopColor="var(--haze)"/>
      </linearGradient>
      <linearGradient id="east" x2=".12" y2=".96">
        <stop stopColor="var(--m2)"/><stop offset=".96" stopColor="var(--haze)"/>
      </linearGradient>
      <linearGradient id="back" x2="0" y2="1">
        <stop stopColor="var(--m3)"/><stop offset="1" stopColor="var(--m1)"/>
      </linearGradient>
      <linearGradient id="bank" x2=".14" y2="1">
        <stop stopColor="var(--m5)"/><stop offset="1" stopColor="var(--m2)"/>
      </linearGradient>
      <linearGradient id="woods" x2=".04" y2="1">
        <stop stopColor="var(--m5)"/><stop offset="1" stopColor="var(--m3)"/>
      </linearGradient>
      <linearGradient id="pine" x2=".8" y2=".05">
        <stop stopColor="var(--m4)"/><stop offset="1" stopColor="var(--m6)"/>
      </linearGradient>
      <linearGradient id="water" x2="0" y2="1">
        <stop stopColor="var(--haze)"/><stop offset=".4" stopColor="var(--water)"/><stop offset="1" stopColor="var(--bg)"/>
      </linearGradient>
      <linearGradient id="sunbeam" x2="0" y2="1">
        <stop stopColor="var(--sun)"/><stop offset="1" stopColor="var(--sun2)"/>
      </linearGradient>
      <radialGradient id="sunlight">
        <stop stopColor="var(--sun2)" stopOpacity=".58"/><stop offset="1" stopColor="var(--sun2)" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="wash"><stop stopColor="var(--sky)"/><stop offset=".52" stopColor="var(--sky)" stopOpacity="0"/></linearGradient>
      <linearGradient id="fade" x2="0" y2="1"><stop stopColor="var(--bg)" stopOpacity="0"/><stop offset="1" stopColor="var(--bg)"/></linearGradient>
      <linearGradient id="sheer"><stop stopColor="var(--sail)"/><stop offset=".72" stopColor="var(--paper-sun)"/><stop offset="1" stopColor="var(--sail)"/></linearGradient>
      <filter id="fleck" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".64" numOctaves="3" seed="11" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/>
      </filter>
      <g id="shore"><path d={land(shore,208)+shoreTrees+reeds} fill="url(#bank)"/></g>
      <g id="right-shore">
        <path d={land(bank,200)+bankPines} fill="url(#bank)"/>
        <path d="M748 199H1100V202Q899 199 748 201Z" fill="var(--m3)"/>
      </g>
      <g id="last-hill">
        <path d={land(woods,232)+farTrees} fill="url(#woods)"/>
        <path d="M826 233l34-5 40-2 18 8-70 1Z" fill="var(--m4)"/>
        <path d={land(tip,244)+pines} fill="url(#pine)"/>
        <path d="M888 244l14-5 42-7 156-7v27Z" fill="url(#pine)"/>
      </g>
      <g id="boat">
        <path d="M-21 -5.8Q-2 -2 22 -5L16 -.1Q1 1 -15 0Z" fill="var(--boat)"/>
        <path d="M-8 -4v-3h17l3 3Z" fill="var(--boat)"/>
        <path d="M-1 -6v-53" stroke="var(--boat)" strokeWidth="1.1"/>
        <path d="M-2 -54Q-4 -32 -18 -10L-2 -8Z" fill="var(--sail)" stroke="var(--boat)" strokeOpacity=".14" strokeWidth=".4"/>
        <path d="M.6 -55Q19 -36 17 -11L.6 -8Z" fill="url(#sheer)" stroke="var(--boat)" strokeOpacity=".09" strokeWidth=".4"/>
        <path d="M.6 -51L.6 -9L5 -10Q7 -30 .6 -51" fill="var(--m2)" opacity=".35"/>
        <path d="M-1 -59h-10l10 4Z" fill="var(--sun2)"/>
        <path d="M-2 -55l-18 49M1 -55L21 -6" stroke="var(--boat)" strokeOpacity=".4" strokeWidth=".6"/>
      </g>
    </defs>
    <rect width="1100" height="310" fill="var(--sky)"/>
    <ellipse cx="805" cy="76" rx="246" ry="176" fill="url(#sunlight)" opacity=".62"/>
    <g className="stars" fill="var(--sun)">{stars}</g>
    <circle cx="805" cy="72" r="32" fill="url(#sunbeam)"/>
    <path d="M775 87q62-6 86-1 20 3 72 1-40 4-98 3t-60-3M456 97q62-5 82 0t75-1q-40 7-85 4Z" fill="var(--haze)" opacity=".78"/>
    <path d={land(distant,187)} fill="url(#far)"/>
    <path d={land(east,184)} fill="url(#east)"/>
    <path d={land(west,183)} fill="url(#east)"/>
    <path d={land(back,185)} fill="url(#back)"/>
    <path d="M702 148q112 2 153-7 38-6 111 0-65-1-114 5t-150 2M388 133q92 7 115 17 50 8 125 3-64 14-134-1Z" fill="var(--haze)" opacity=".6"/>
    <rect y="181" width="1100" height="129" fill="url(#water)"/>
    <path d={land(low,195)+westPines} fill="url(#back)"/>
    <path d="M238 191L579 192L646 196L499 198H230Z" fill="var(--m1)"/>
    <use href="#right-shore" transform="translate(0 305) scale(1 -.52)" opacity=".31"/>
    <use href="#right-shore"/>
    <use href="#shore" transform="translate(0 348) scale(1 -.67)" opacity=".23"/>
    <use href="#shore"/>
    <use href="#last-hill" transform="translate(-2 380) scale(1 -.55)" opacity=".27"/>
    <use href="#last-hill"/>
    <clipPath id="lake-bed"><path d="M0 182H883L760 200 863 202 910 213 825 234 873 235 873 248 1100 253V310H0Z"/></clipPath>
    <path d={glints} fill="var(--haze)" clipPath="url(#lake-bed)"/>
    <path d={warm} stroke="var(--sun2)" strokeWidth="1.5" strokeLinecap="round" opacity=".95"/>
    <g transform="translate(671,241)">
      <use href="#boat" transform="scale(1 -.58)" opacity=".24"/>
      <path d="M-42 0h73M-18 4H8M27 3h14m-51 6h38m-60 7h38m-17 7h29" stroke="var(--haze)" strokeWidth="1.4" strokeLinecap="round" opacity=".85" fill="none"/>
      <use href="#boat"/>
    </g>
    <g className="birds" fill="none" stroke="var(--bird)" strokeWidth="1.65" strokeLinecap="round">
      <path d="M469 74q6-1 10 5 2-7 10-8M501 61q4 0 7 4 3-6 9-6M514 89q5-2 8 2 2-5 7-5M555 66q4 0 6 3 1-4 5-4"/>
    </g>
    <rect width="1100" height="310" fill="url(#wash)"/>
    <rect width="1100" height="310" filter="url(#fleck)" opacity=".085" style={{mixBlendMode:'multiply'}}/>
    <rect y="233" width="1100" height="77" fill="url(#fade)"/>
  </svg>
)
export const Landscape=memo(function Landscape(){return staticScenery})
