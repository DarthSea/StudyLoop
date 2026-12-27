import type {Scope} from '../model'

// Jacket, cloth, text and foil are a single palette per volume. These never enter a backup.
const editions=[
  {motif:'graph',hue:'violet',name:/离散数学|图论|组合数学|计算机网络|discrete math|computer networks?/i},
  {motif:'tree',hue:'blue',name:/数据结构|算法|data structures?|algorithms?/i},
  {motif:'logic',hue:'sand',name:/电路|数电|数字逻辑|逻辑设计|数字电子|verilog|digital logic/i},
  {motif:'chip',hue:'pine',name:/系统基础|计算机组成|体系结构|计算机系统|微机原理|操作系统|嵌入式|computer systems?|architecture|operating system/i},
  {motif:'nets',hue:'rose',name:/深度学习|机器学习|神经网络|人工智能|deep learning|neural networks?|machine learning/i},
  {motif:'wave',hue:'ocean',name:/微积分|高等数学|数学分析|高数|信号与系统|calculus/i},
  {motif:'curve',hue:'ochre',name:/概率|统计|probability|statistics/i},
  {motif:'space',hue:'indigo',name:/物理|电磁|天文|量子|力学|physics|astronomy/i},
  {motif:'planes',hue:'ochre',name:/代数|几何|矩阵|algebra|geometry/i},
  {motif:'shell',hue:'sage',name:/生物|生命|医学|植物|生态|biology/i},
  {motif:'pages',hue:'claret',name:/文|英语|日语|写作|历史|哲学|政治|english|history|language/i}
] as const
export type Motif=typeof editions[number]['motif']
export type Binding=Omit<typeof editions[number],'name'> & {title:string;subtitle:string;number:string}
const captions=new Map(Object.entries({
  '离散数学':'Discrete Mathematics','图论':'Graph Theory','数据结构':'Data Structures','算法':'Algorithms',
  '数字逻辑':'Digital Logic','数字电路':'Digital Circuits','计算机系统基础':'Computer Systems',
  '计算机组成原理':'Computer Organization','深度学习':'Deep Learning','人工智能':'Artificial Intelligence',
  '机器学习':'Machine Learning','高等数学':'Advanced Mathematics','微积分':'Calculus','线性代数':'Linear Algebra',
  '大学物理':'College Physics','大学英语':'College English','概率论与数理统计':'Probability & Statistics',
  '计算机网络':'Computer Networks','操作系统':'Operating Systems','数据库原理':'Database Systems'
}))
function labelHash(s:string){
  let n=0
  for(const ch of s)n=(n*31+ch.codePointAt(0)!)>>>0
  return n
}
export function bind(subject:Scope,ordinal:number):Binding{
  const title=subject.name.trim(),seed=labelHash(title||subject.id)
  const known=editions.find(x=>x.name.test(title))
  const motif=known?.motif??editions[(seed%(editions.length-5))+5].motif
  const hue=known?.hue??editions[(seed>>>7)%editions.length].hue
  return {title,subtitle:captions.get(title)||'',motif,hue,number:String(Math.max(1,ordinal+1)).padStart(2,'0')}
}
