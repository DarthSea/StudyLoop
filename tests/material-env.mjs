import {user,url,worker,database,accountFor} from './v3-fixture.mjs'
export function materialEnv(){
  const db=database(),files=new Map()
  db.env.BUCKET={
    async put(k,b){const saved=Uint8Array.from(b);files.set(k,saved);return {size:saved.length}},
    async get(k){const v=files.get(k);return v?{size:v.length,arrayBuffer:async()=>v.slice().buffer}:null},
    async delete(k){files.delete(k)},
  }
  const request=(action,data,owner=user,origin=url,account=accountFor(owner))=>{
    const binary=action==='upload'
    const headers={'Content-Type':binary?'application/octet-stream':'application/json','X-StudyLoop-Account':account,Origin:origin}
    if(owner)headers['oai-authenticated-user-id']=owner
    return worker.fetch(new Request(url+'/api/studyloop/materials',{method:'POST',headers,body:binary?data:JSON.stringify({action,data})}),db.env)
  }
  return Object.assign(db,{files,request})
}
export function pack(body,meta,parts){
  const index=Buffer.from(JSON.stringify({meta,parts})),n=Buffer.alloc(4)
  n.writeUInt32BE(index.length);return Buffer.concat([n,index,body])
}
