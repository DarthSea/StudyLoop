import {memo} from 'react'
import type {Motif} from './Bindings'

type XY=readonly [number,number]
const range=(n:number)=>Array.from({length:n},(_,i)=>i)
const ring=(x:number,y:number,r:number,n:number,phase=0):XY[]=>range(n).map(i=>{
  const t=i*2*Math.PI/n+phase
  return [+(x+r*Math.cos(t)).toFixed(2),+(y+r*Math.sin(t)).toFixed(2)]
})
const line=(a:XY,b:XY)=>'M'+a+'L'+b
const loop=(a:XY[])=>'M'+a.join('L')+'Z'
const dots=(a:XY[],r:number)=>a.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={r} />)
const web=ring(99,162,59,12,Math.PI/12)
const inner=ring(99,162,28,6)
const pins=range(8).map(i=>{const x=54+5.4*i,y=165+2.85*i;return 'M'+x+' '+y+'v22l-26 14v38'})
const waves=range(26).map(i=>'M-20 '+(170+i*3.5)+'C44 '+(64+i*4)+' 100 '+(288-i*5.2)+' 201 '+(105+i*4.6))
const nodes=[4,7,9,7,4].map((n,k)=>range(n).map(j=>[21+k*39,164+(j-(n-1)/2)*14] as XY))
const branches=range(5).map(k=>range(2**k).map(j=>[98+((j+.5)/(2**k)-.5)*168,111+k*26] as XY))
const traces=range(7).map(i=>'M'+(14+i*14)+' 241v-'+(26+i*7)+'l19 -19v-'+(32+i%3*11)+'l17 -17h81')

export const Engraving=memo(function Engraving({motif}:{motif:Motif}){
  const foil='var(--foil)',base='var(--cloth)',ink='var(--print)'
  return <g stroke="currentColor" fill="none" strokeWidth=".87" strokeLinecap="round" strokeLinejoin="round">
    {motif==='graph'?<>
      <circle cx="99" cy="162" r="77" strokeDasharray="1 3" opacity=".5"/>
      <circle cx="99" cy="162" r="66" opacity=".4"/>
      <path d={web.map((p,i)=>line(p,web[(i+4)%12])+line(p,web[(i+5)%12])).join('')} opacity=".47" />
      <path d={loop(web)+loop(inner)+web.map((p,i)=>line(p,inner[Math.floor(i/2)])+line(p,web[(i+2)%12])).join('')} opacity=".93"/>
      <g stroke={foil} strokeWidth="1.25"><path d={loop(web.filter((_,i)=>!(i%3)))+loop(web.filter((_,i)=>i%3===1))}/></g>
      <g stroke={ink} fill={base} strokeWidth="1.45">{dots(web,3.5)}</g>
      <g stroke={base} fill={foil}>{dots(inner,3.25)}{dots(web.filter((_,i)=>!(i%3)),4.25)}</g>
    </>:motif==='tree'?<>
      <circle cx="98" cy="172" r="72" fill={ink} opacity=".055"/>
      <path d={range(8).map(i=>'M13 '+(111+i*13)+'H180').join('')} opacity=".32" strokeDasharray="1 4" />
      {branches.map((layer,k)=><g key={k}>
        {k>0&&<path strokeWidth={2.6-k*.36} d={layer.map(([x,y],i)=>{
          const [a,b]=branches[k-1][Math.floor(i/2)]
          return 'M'+a+' '+b+'C'+a+' '+(b+13)+' '+x+' '+(y-13)+' '+x+' '+y
        }).join('')}/>}
        <g strokeWidth="1.6" fill={k%2?base:ink}>{dots(layer,8-1.38*k)}</g>
        <g stroke="none" fill={foil}>{dots(layer.filter((_,i)=>!(i%3)),7.9-1.38*k)}</g>
      </g>)}
      <path d="M20 225H176" strokeWidth=".6"/>
    </>:motif==='logic'?<>
      <path d="M15 121H180M15 137H180M15 153H180M15 169H180M15 185H180M15 201H180M15 217H180" opacity=".42" strokeDasharray=".25 5" strokeWidth="1.6"/>
      <path d={traces.join('')} opacity=".36" strokeWidth="1.2"/>
      <g strokeWidth="2.2">
        <path d="M6 135h41m-41 18h41M6 182h39M6 202h39M84 144h12v16h17m-29 32h12v-14h17m39-9h31"/>
        <path d="M45 126h18a18 18 0 0 1 0 36H45ZM43 174Q56 192 43 210H53Q73 210 84 192Q73 174 53 174Z" fill={base}/>
        <path d="M112 151h17a18 18 0 0 1 0 36h-17Z" fill={foil}/><circle cx="151" cy="169" r="4" fill={base}/>
        <g fill={foil}>{dots([[29,135],[29,182],[96,160],[96,178],[169,169]],3.25)}</g>
      </g><path d="M20 110h11v-8h16v8h17v-8h19v8h32v-8h17v8h39M20 228h11v-8h16v8h17v-8h19v8h32v-8h17v8h39" />
    </>:motif==='chip'?<>
      <path d={pins.join('')} opacity=".63"/>
      <path d={pins.join('')} transform="translate(192 0) scale(-1 1)" opacity=".63"/>
      <g strokeWidth="1.2">{[36,18,0].map((dy,i)=><g key={i} transform={'translate(0 '+dy+')'}>
        <path d="M30 136l66-35 66 35v6l-66 35-66-35z" fill={base}/>
        <path d="M30 136l66 35 66-35M96 171v6M42 136l54-28 54 28-54 28z" fill={ink} fillOpacity=".08"/>
        <path d="M72 120l-9-5m0 10-9-5m0 10-9-5m75-5 9-5m0 10 9-5m0 10 9-5" stroke={foil}/>
      </g>)}</g>
      <path d="M61 136l35-19 35 19-35 19Z" stroke={foil} fill={foil} fillOpacity=".8"/>
      <path d="M80 136l16-8 16 8-16 8Z" stroke={base} strokeWidth="1.4"/>
      <path d="M21 167v-29L96 97l75 41v29M21 196l75 40 75-40" strokeDasharray="2 4" />
    </>:motif==='nets'?<>
      <circle cx="99" cy="164" r="61" fill={foil} fillOpacity=".16" stroke="none"/>
      <path d={nodes.slice(1).map((layer,k)=>layer.map(p=>nodes[k].map(q=>line(p,q)).join('')).join('')).join('')} opacity=".49" strokeWidth=".66"/>
      <path d={line(nodes[0][2],nodes[1][1])+line(nodes[1][1],nodes[2][5])+line(nodes[2][5],nodes[3][4])+line(nodes[3][4],nodes[4][0])} strokeWidth="2" stroke={foil}/>
      {nodes.map((a,k)=><g key={k} strokeWidth="1.25" fill={k%2?base:ink}>{dots(a,3.2)}</g>)}
      <g fill={foil} stroke={base}>{dots([nodes[0][2],nodes[1][1],nodes[2][5],nodes[3][4],nodes[4][0]],4.2)}</g>
    </>:motif==='wave'?<>
      <path d="M16 181H179M98 101V235" strokeWidth="1.4"/>
      <path d={waves.join('')}/>
      <path d={waves[5]+waves[9]+waves[12]} stroke={foil} strokeWidth="1.4"/>
    </>:motif==='curve'?<>
      <path d="M20 206H174M96 105V218M30 120H163M30 147H163M30 174H163" opacity=".45" strokeDasharray="2 3"/>
      {range(13).map(i=><path key={i} d={'M14 205 C'+(96-17-i*2)+' 205 '+(95-i*3)+' '+(104+i*6)+' 96 '+(104+i*6)+' S'+(113+i*2)+' 205 178 205'} stroke={i%4?ink:foil} strokeWidth={i%4?.8:1.8}/>)}
      <path d="M18 206H175M53 206v6M96 206v6M139 206v6" strokeWidth="1.6"/>
    </>:motif==='space'?<>
      <circle cx="98" cy="168" r="27" fill={foil} stroke="none"/>
      {range(8).map(i=><ellipse key={i} cx="98" cy="168" rx="82" ry="27" transform={'rotate('+(i*22.5)+' 98 168)'}/>)}
      <g fill={ink}>{dots(ring(98,168,82,8),3)}</g>
    </>:motif==='planes'?<>
      {range(18).map(i=><rect key={i} x={35+i*1.7} y={105+i*1.7} width={126-i*3.4} height={126-i*3.4} transform={'rotate('+(i*4)+' 98 168)'} stroke={i%6?ink:foil}/>)}
    </>:motif==='shell'?<>
      {range(22).map(i=><ellipse key={i} cx={98+i/3} cy="140" rx={23+i/3} ry={40+i/2} transform={'rotate('+(i*16.36)+' 98 167)'}/>)}
      <circle cx="98" cy="167" r="11" fill={foil}/>
    </>:<>
      {range(12).map(i=><g key={i} transform={'translate(0 '+i*4+')'}>
        <path d="M23 117Q57 109 97 148Q139 109 171 117M23 117L58 140L97 148L137 140L171 117"/>
      </g>)}<path d="M97 148v63" stroke={foil} strokeWidth="2"/>
    </>}
  </g>
})
