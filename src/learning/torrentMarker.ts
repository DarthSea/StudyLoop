import {digest} from './material'

// Only check the outer bencode structure. Skip byte strings by length, without
// decoding names, URLs, file lists or tracker data. This is not a BT client.
function hasInfo(bytes:Uint8Array){
  let at=0,budget=65536,info=false
  const digit=()=>bytes[at]>=48&&bytes[at]<=57
  const require=(ok:boolean)=>{if(!ok)throw Error('invalid marker')}
  function skipString(){
    const start=at
    let n=0
    while(digit()){
      n=n*10+bytes[at++]-48
      require(at-start<=7)
    }
    require(start<at&&(at-start===1||bytes[start]!==48)&&bytes[at++]===58&&at+n<=bytes.length)
    at+=n
    return n
  }
  function skip(depth:number){
    require(depth<32&&--budget>=0)
    if(digit()){skipString();return}
    const type=bytes[at++]
    if(type===105){
      const negative=bytes[at]===45
      if(negative)at++
      const start=at
      while(digit())at++
      require(start<at&&(bytes[start]!==48||(!negative&&at===start+1))&&bytes[at++]===101)
      return
    }
    require(type===100||type===108)
    while(bytes[at]!==101){
      if(type===100){
        const n=skipString()
        if(!depth&&n===4&&bytes[at-4]===105&&bytes[at-3]===110&&bytes[at-2]===102&&bytes[at-1]===111){
          require(!info&&bytes[at]===100&&bytes[at+1]!==101)
          info=true
        }
      }
      skip(depth+1)
    }
    at++
  }
  try{skip(0);return info&&at===bytes.length}catch{return false}
}

export async function torrentMarker(file:File){
  if(!/\.torrent$/i.test(file.name)||!file.size||file.size>2*1024*1024)
    throw Error('请选择不超过 2 MB 的非空 .torrent 文件。')
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(!hasInfo(bytes))throw Error('种子文件结构不完整，请重新选择。')
  return digest(bytes)
}
