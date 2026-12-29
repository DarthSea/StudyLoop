import {memo,useId} from 'react'
import {Book} from '../design/Book'
import type {Scope} from '../model'

// Small two-ink diagrams. They are decorative and never used to infer a relationship.
const marks=['compass','wave','rings','prism','leaf','orbit'] as const
function selectMark(title:string,index:number){
  if(/Prim/i.test(title))return 'prim'
  if(/Kruskal/i.test(title))return 'forest'
  if(/割|划分/.test(title))return 'cut'
  if(/交换|匹配/.test(title))return 'exchange'
  if(/递推|递归|数列|初始/.test(title))return 'spiral'
  if(/叶|根与|植物|生物/.test(title))return 'leaf'
  if(/树的遍历|搜索树|DFS|BFS|查找|搜索/.test(title))return 'traverse'
  if(/最小生成树/.test(title))return 'span'
  if(/树的基本性质/.test(title))return 'leaf'
  if(/生成树/.test(title))return 'mesh'
  if(/二叉树|树与|树的/.test(title))return 'tree'
  if(/编码|矩阵|海明|距离|数组/.test(title))return 'matrix'
  if(/网络流|路径|进程|控制流|连通|链表/.test(title))return 'flow'
  if(/栈|数据表示|存储|文件|队列/.test(title))return 'stack'
  if(/图论|图的|图$|欧拉|哈密尔顿|顶点/.test(title))return 'mesh'
  if(/指令|系统|机器|设备|寄存器|输入输出|控制|中断/.test(title))return 'chip'
  if(/函数|积分|特征|信号|波形/.test(title))return 'wave'
  if(/几何|代数|空间|坐标/.test(title))return 'prism'
  return marks[index%marks.length]
}
type Mark=ReturnType<typeof selectMark>
function Dots({points,highlight=-1}:{points:number[][],highlight?:number}){
  return <>{points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===highlight?3.7:2.7}
    fill={i===highlight?'var(--foil)':'var(--stamp-paper)'} stroke={i===highlight?'var(--foil)':'currentColor'}/>)}</>
}
function Diagram({mark}:{mark:Mark}){
  switch(mark){
    case 'prim':
    case 'forest':
      return <>
        <path d="M14 37 24 16 44 20 51 39 30 49Z M14 37 44 20 30 49" strokeDasharray="2 3" opacity=".48"/>
        {mark==='prim'?<><path d="M24 16 14 37 30 49 44 20 51 39" strokeWidth="2.6"/>
          <path d="M19 11a9 9 0 0 1 13 8" stroke="var(--foil)"/></>:<>
          <path d="M14 37 24 16 44 20M51 39 30 49" strokeWidth="2.6"/>
          <path d="M30 49 44 20" stroke="var(--foil)" strokeWidth="2.4" strokeDasharray="3.5 4"/></>}
        <Dots points={[[14,37],[24,16],[44,20],[51,39],[30,49]]} highlight={mark==='prim'?1:3}/>
      </>
    case 'cut':return <>
      <path d="M16 20 13 39 26 34 16 20M39 25 50 20 46 43Z M26 34 39 25"/>
      <path d="M16 20H50M13 39 46 43" strokeDasharray="2 3" opacity=".5"/>
      <path d="M36 12 28 52" stroke="var(--foil)" strokeDasharray="4 3" strokeWidth="2.5"/>
      <Dots points={[[16,20],[13,39],[26,34],[39,25],[50,20],[46,43]]}/>
    </>
    case 'exchange':return <>
      <path d="M15 32a17 17 0 0 1 30-11L49 26M50 16 49 26 39 25M49 32a17 17 0 0 1-30 11L15 38M14 48 15 38 25 39" strokeWidth="2.4"/>
      <path d="M26 32 32 26 38 32 32 38Z" fill="var(--foil)" stroke="var(--foil)"/>
    </>
    case 'spiral':return <>
      <path d="M10 19H53V46H10ZM37 19V46M37 35H53M43 35V46M37 39H43" strokeWidth="1" opacity=".5"/>
      <path d="M10 46A27 27 0 0 1 37 19A16 16 0 0 1 53 35A11 11 0 0 1 42 46A7 7 0 0 1 35 39A4 4 0 0 1 39 35A3 3 0 0 1 42 38" strokeWidth="2.4"/>
      <circle cx="40" cy="38" r="2.6" fill="var(--foil)" stroke="none"/>
    </>
    case 'tree':case 'traverse':return <>
      <path d="M32 15 21 30 13 46M21 30 26 47M32 15 43 30 38 47M43 30 51 46" strokeWidth="2.2"/>
      {mark==='traverse'&&<path d="M10 36Q22 5 32 7T54 35" stroke="var(--foil)" strokeDasharray="3 4"/>}
      <Dots points={[[32,15],[21,30],[43,30],[13,46],[26,47],[38,47],[51,46]]} highlight={mark==='tree'?0:3}/>
    </>
    case 'span':return <>
      <path d="M11 33 31 13 53 33 32 51Z M11 33H53" strokeDasharray="2.5 3" opacity=".57"/>
      <path d="M31 13 11 33M53 33 32 51" strokeWidth="2.5"/>
      <path d="M11 33H53" stroke="var(--foil)" strokeWidth="2.3"/>
      <Dots points={[[11,33],[31,13],[53,33],[32,51]]} highlight={0}/>
    </>
    case 'mesh':return <>
      <path d="M32 12 51 26 44 47H20L13 26Z M32 12 44 47 13 26H51L20 47Z"/>
      <Dots points={[[32,12],[51,26],[44,47],[20,47],[13,26]]} highlight={1}/>
    </>
    case 'chip':return <>
      <rect x="18" y="18" width="28" height="28" rx="4"/><rect x="25" y="25" width="14" height="14" rx="2" fill="currentColor" fillOpacity=".15"/>
      {[0,90,180,270].map(a=><path key={a} transform={'rotate('+a+' 32 32)'} d="M24 18V11M32 18V11M40 18V11"/>)}
      <circle cx="31" cy="31" r="3" fill="var(--foil)" stroke="none"/>
    </>
    case 'stack':return <>
      <path d="M10 23 32 12 54 23 32 34Z" fill="currentColor" fillOpacity=".12"/>
      <path d="M11 32 32 43 53 32M11 41 32 52 53 41" strokeWidth="2.3"/>
      <path d="M23 23 32 18 41 23 32 28Z" stroke="var(--foil)" fill="var(--foil)" fillOpacity=".6"/>
    </>
    case 'matrix':return <>
      <path d="M18 14H13V50H18M46 14H51V50H46"/>
      {Array.from({length:9},(_,i)=><rect key={i} x={19+i%3*10} y={19+Math.floor(i/3)*10} width="5" height="5" rx="1" strokeWidth="1.4"
        fill={i%4===0?'var(--foil)':'currentColor'} fillOpacity={i%4===0?1:.13} stroke={i%4===0?'var(--foil)':'currentColor'}/>)}
    </>
    case 'flow':return <>
      <path d="M12 33C20 32 22 17 32 17S44 32 52 33M12 33C20 34 22 47 32 47S44 34 52 33M12 33H52M32 17V47"/>
      <Dots points={[[12,33],[32,17],[32,33],[32,47],[52,33]]} highlight={2}/>
    </>
    case 'leaf':return <>
      <path d="M16 45Q10 22 49 13Q47 52 19 46M14 51 40 24M27 37 26 27M27 37 38 35M33 31 33 22"/>
      <path d="M21 43 30 42" stroke="var(--foil)" strokeWidth="2.4"/>
    </>
    case 'wave':return <>
      <path d="M10 33H54M18 49V15M27 16V48M37 16V48M47 16V48" strokeDasharray="2 3" opacity=".6"/>
      <path d="M10 33C18 33 19 15 26 15S33 49 40 49 46 33 54 33" strokeWidth="2.4"/>
      <Dots points={[[26,15],[40,49]]} highlight={0}/>
    </>
    case 'prism':return <>
      <path d="M32 11 51 23V42L32 53 13 42V23Z M13 23 32 35 51 23M32 35V53"/>
      <path d="M13 42 32 30 51 42M32 30V11" stroke="var(--foil)" strokeDasharray="3 3"/>
    </>
    case 'rings':return <>
      <circle cx="24" cy="32" r="13" fill="currentColor" fillOpacity=".1"/><circle cx="40" cy="32" r="13"/>
      <path d="M32 22Q42 32 32 42Q22 32 32 22" stroke="var(--foil)" fill="var(--foil)" fillOpacity=".4"/>
    </>
    case 'orbit':return <>
      {[0,60,120].map(a=><ellipse key={a} cx="32" cy="32" rx="21" ry="9" transform={'rotate('+a+' 32 32)'}/>)}
      <circle cx="32" cy="32" r="3" fill="var(--foil)" stroke="none"/>
    </>
    default:return <>
      <circle cx="32" cy="32" r="16"/>
      <path d="M32 10V54M10 32H54" strokeDasharray="2 3" opacity=".6"/>
      <path d="M20 46 28 28 45 17 36 36Z" fill="currentColor" fillOpacity=".12"/>
      <path d="M28 28 45 17 36 36Z" fill="var(--foil)" stroke="var(--foil)"/>
    </>
  }
}

// The same seal travels from directory to diagram to reader.
export const Insignia=memo(function Insignia({title,index,subject}:{title:string,index:number,subject?:Scope}){
  const id=useId()
  if(subject)return <span className="at-book-plate"><Book subject={subject} ordinal={index} small/></span>
  const mark=selectMark(title,index)
  return <svg className="at-seal" viewBox="0 0 64 64" data-art={mark} focusable="false" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={id} x2=".8" y2="1">
        <stop stopColor="var(--stamp-paper)"/><stop offset="1" stopColor="var(--stamp-dye)"/>
      </linearGradient>
    </defs>
    <circle cx="32" cy="32" r="31" strokeWidth=".9" strokeOpacity=".36" fill={'url(#'+id+')'}/>
    <circle cx="32" cy="32" r="27.4" strokeWidth="1.2" strokeOpacity=".45" strokeDasharray=".7 3.4"/>
    <path d="M7 22a27 27 0 0 1 15-15M42 57a27 27 0 0 0 15-15" strokeWidth="1.4" strokeOpacity=".76"/>
    <Diagram mark={mark}/>
  </svg>
})

export function Rosette(){
  return <svg className="at-rosette" viewBox="-164 -108 328 216" fill="none" stroke="currentColor" aria-hidden="true">
    {[0,1,2,3,4,5].map(i=><ellipse key={i} rx={146+i*1.8} ry={79-i*2.4}
      transform={'rotate('+(i-2.5)*3.5+')'} strokeOpacity=".16" strokeWidth=".65"/>)}
    <ellipse rx="159" ry="90" strokeDasharray="1.6 5.8" strokeOpacity=".6" strokeWidth=".9"/>
    {[0,180].map(d=><g key={d} transform={'rotate('+d+')'}>
      <path d="M-31 -96Q0 -101 31 -96M-20 -92Q0 -95 20 -92" strokeWidth=".8"/>
      <path d="M0 -105 4 -99 0 -93 -4 -99Z" fill="var(--at-gold)" stroke="none"/>
      <circle cx="-36" cy="-95" r="1.7" fill="currentColor"/><circle cx="36" cy="-95" r="1.7" fill="currentColor"/>
    </g>)}
  </svg>
}
