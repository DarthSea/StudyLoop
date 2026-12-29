// Deterministic pen traces, never sourced from a user. Also used by the benchmark.
export function drawSamples({count,large}){
  let seed=7181
  return Array.from({length:count},(_,i)=>{
    const c=document.createElement('canvas')
    c.width=large&&!i?1024:430;c.height=large&&!i?740:168
    const g=c.getContext('2d')
    g.fillStyle='white';g.fillRect(0,0,c.width,c.height)
    if(large&&!i){
      const d=g.getImageData(0,0,c.width,c.height)
      for(let k=0;k<d.data.length;k+=4){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0
        d.data[k]=d.data[k+1]=d.data[k+2]=224+(seed>>>27)
      }
      g.putImageData(d,0,0)
    }
    g.strokeStyle='#292f52';g.lineWidth=3.5;g.lineCap='round';g.lineJoin='round'
    for(let y=28;y<c.height-18;y+=56){
      g.beginPath()
      for(let x=28;x<c.width-24;x+=2)g.lineTo(x,y+14*Math.sin(x/15+i*.7)+5*Math.cos(x/7+y))
      g.stroke()
    }
    const source=c.toDataURL('image/png')
    return {source,copy:source.length>620000?c.toDataURL('image/jpeg',.87):source}
  })
}
