export const fixture = (id, checked, sequence = null, grade = "91.25") => ({ snapshot_id:id, source_checked_at:checked, ...(sequence === null ? {} : {source_sequence:sequence}), courses:[{id:"course-sample-1",name:"Sample Biology",grade:{value:grade,precision:grade.split(".")[1]?.length ?? 0},assignments:[{id:"assignment-sample-1",name:"Sample Lab",category:"Labs",score:{earned:"18.5",possible:"20",precision:1}}]}] });
export function validateSnapshot(x) {
  if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).some(k=>!['snapshot_id','source_checked_at','source_sequence','courses'].includes(k))) throw Error('invalid');
  if (typeof x.snapshot_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/.test(x.snapshot_id)) throw Error('invalid');
  if (typeof x.source_checked_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x.source_checked_at) || !Number.isFinite(Date.parse(x.source_checked_at))) throw Error('invalid');
  if (!Array.isArray(x.courses) || !x.courses.length || x.courses.length>30) throw Error('invalid');
  const ids=new Set(); for(const c of x.courses){ if(!c || typeof c.id!=='string' || ids.has(c.id) || !/^\s*(Sample|Synthetic) /.test(c.name) || !c.grade || !Array.isArray(c.assignments)) throw Error('invalid'); ids.add(c.id); }
  return structuredClone(x);
}
export class SnapshotStore {
  constructor(owner='owner-fixture'){ this.owner=owner; this.rows=[]; this.head=null; }
  async read(principal) { if(principal?.role!=='owner' || principal.id!==this.owner) return {status:principal?403:401}; return {status:200,body:this.head ? structuredClone(this.rows.find(x=>x.snapshot_id===this.head.snapshot_id)) : null}; }
  async write(principal, payload) {
    if(principal?.role!=='writer') return {status:principal?403:401};
    let x; try{x=validateSnapshot(payload)}catch{return {status:400};}
    if(this.rows.some(r=>r.snapshot_id===x.snapshot_id)) return {status:200,reason:'duplicate'};
    if(this.head){ const currentTime=Date.parse(this.head.source_checked_at), incomingTime=Date.parse(x.source_checked_at); if(incomingTime===currentTime) return {status:409,reason:'duplicate'}; if(incomingTime<currentTime) return {status:409,reason:'stale'}; if((x.source_sequence==null)!=(this.head.source_sequence==null)) return {status:409,reason:'ordering_mode_mismatch'}; if(x.source_sequence!==undefined && x.source_sequence<=this.head.source_sequence) return {status:409,reason:x.source_sequence===this.head.source_sequence?'duplicate':'stale'}; }
    this.rows.push(x); this.head=x; return {status:201,accepted:true};
  }
}
