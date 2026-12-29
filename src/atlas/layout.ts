// A bounded ring of equal footprints keeps layout stable with long Chinese titles.
// Distances are in CSS pixels before the camera transform.
export type XY={x:number,y:number}
export type Frame=XY & {w:number,h:number}
export type Camera=XY & {zoom:number,batch:number}
export const origin:Camera={x:0,y:0,zoom:1,batch:0}
export const limit=(width:number,height:number)=>width<520||height<390?4:8
export function arrange(width:number,height:number,count:number){
  const narrow=width<520
  const w=narrow?Math.max(122,Math.min(164,(width-40)/2)):Math.min(234,Math.max(142,Math.floor((width-88)/3)))
  const h=narrow?68:88
  const focus:Frame={x:0,y:0,w:narrow?Math.min(190,w+22):w+22,h:h+24}
  const rx=Math.max(w+43,Math.min((width-w)/2-28,width*.31))
  const ry=Math.max(h+52,Math.min(232,(height-h)/2-28,height*.31))
  const out=[focus]
  for(let i=0;i<count;i++){
    let x=0,y=0
    if(narrow){
      const upper=Math.ceil(count/2),top=i<upper,size=top?upper:count-upper
      // Keep the clockwise order at four points, even on the compact layout.
      const column=count===4&&!top?3-i:i%upper
      x=size===1?0:(column===0?-1:1)*(w+14)/2
      y=top?-ry:ry
    }else if(count===1){
      y=-ry
    }else if(count===2){
      x=i?rx:-rx;y=i?ry*.29:-ry*.29
    }else if(count===3){
      x=[0,rx,-rx][i];y=[-ry,ry*.61,ry*.61][i]
    }else if(count===4){
      x=[-rx,rx,rx,-rx][i]*.92;y=[-ry,-ry,ry,ry][i]*.94
    }else{
      // Use rows of three at top and bottom and reserved side slots at mid-height.
      const spots=count===5?[[-1,-1],[1,-1],[1,1],[0,1],[-1,1]]:
        count===6?[[-1,-1],[0,-1],[1,-1],[1,1],[0,1],[-1,1]]:
        count===7?[[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1]]:
        [[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]]
      const [col,row]=spots[i]
      x=col*rx*(row ? .94 : 1)
      y=row*ry*(col ? .87 : 1)
    }
    out.push({x,y,w,h})
  }
  return out
}
export function fit(frames:Frame[],width:number,height:number){
  const reach=(axis:'x'|'y',size:'w'|'h')=>Math.max(...frames.map(f=>Math.abs(f[axis])*2+f[size]))
  return Math.min(1,Math.max(.35,width/(reach('x','w')+54)),Math.max(.35,height/(reach('y','h')+54)))
}
