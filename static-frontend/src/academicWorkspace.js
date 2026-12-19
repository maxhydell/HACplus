const KEY='hacplus.manual-assignments.v1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch{return []}};
const save=x=>localStorage.setItem(KEY,JSON.stringify(x));
const val=v=>v&&typeof v==='object'?(v.provenance==='missing'?null:v.value??v.raw??null):v;
const gradeOf=c=>{const v=val(c?.grade??c?.average);return Number.isFinite(Number(v))?Number(v):null};
export function mountAcademicWorkspace(root,snapshot){
 const shell=root.querySelector('.hac-grade-content'); if(!shell)return;
 const courses=Array.isArray(snapshot?.courses)?snapshot.courses:[];
 const manual=read();
 const assignments=courses.flatMap(c=>(c.assignments||[]).map(a=>({...a,course:c.name,source:'HAC',dateDueText:a.dateDue?.raw??a.dateDue??'',dateDueISO:a.dateDue?.iso??a.dateDue??'',dateAssignedText:a.dateAssigned?.raw??a.dateAssigned??'',earned:val(a.score),possible:val(a.totalPoints),percent:val(a.percentage)}))).concat(manual.map(a=>({...a,source:'Manual',dateDueText:a.dateDue||'',dateDueISO:a.dateDue||'',earned:a.earned??null,possible:a.possible??null,percent:null})));
 const today=new Date(); today.setHours(0,0,0,0);
 const parseDate=s=>{if(!s)return null;const d=new Date(s);return Number.isNaN(+d)?null:d};
 const upcoming=assignments.filter(a=>{const d=parseDate(a.dateDueISO);return d&&d>=today&&a.earned==null});
 const recent=assignments.filter(a=>a.earned!=null||a.percent!=null).sort((a,b)=>(parseDate(b.dateDueISO)||0)-(parseDate(a.dateDueISO)||0));
 const nav=document.createElement('nav');nav.className='hac-workspace-nav';nav.setAttribute('aria-label','HACplus sections');
 const views=['Overview','Assignments','Upcoming','GPA','Transcript','Reports','Settings'];
 nav.innerHTML=views.map((v,i)=>'<button type="button" data-view="'+v.toLowerCase()+'" class="'+(!i?'active':'')+'">'+v+'</button>').join('');
 const host=document.createElement('section');host.className='hac-workspace-panel';host.id='hac-workspace-panel';
 shell.insertBefore(nav,shell.querySelector('.hac-grade-snapshot'));shell.insertBefore(host,shell.querySelector('.hac-grade-snapshot'));
 const renderList=(items)=>items.length?'<div class="hac-workspace-list">'+items.map(a=>'<article class="hac-workspace-row"><div><strong>'+esc(a.name||'Untitled assignment')+'</strong><small>'+esc(a.course||'')+' · '+esc(a.category||'Assignment')+' · '+esc(a.dateDueText||'No due date')+' · <span class="hac-source-'+a.source.toLowerCase()+'">'+a.source+'</span></small></div><b>'+esc(a.earned!=null?(a.earned+' / '+(a.possible??'?')):a.percent!=null?(a.percent+'%'):'Not graded')+'</b>'+(a.source==='Manual'?'<span class="hac-manual-row-actions"><button type="button" data-edit-manual="'+esc(a.id)+'">Edit</button><button type="button" data-delete-manual="'+esc(a.id)+'">Delete</button></span>':'')+'</article>').join('')+'</div>':'<p class="hac-grade-empty">No assignments are available in this snapshot yet.</p>';
 const render=view=>{
  nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  if(view==='overview'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">YOUR SCHOOL</p><h2>Academic overview</h2><p>Live HAC records plus clearly separated personal planning.</p></div></div><div class="hac-workspace-stats"><article><small>Courses</small><b>'+courses.length+'</b></article><article><small>HAC assignments</small><b>'+assignments.filter(a=>a.source==='HAC').length+'</b></article><article><small>Upcoming</small><b>'+upcoming.length+'</b></article><article><small>Manual</small><b>'+manual.length+'</b></article></div><h3>Recently graded</h3>'+renderList(recent.slice(0,8));}
  if(view==='assignments'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">ALL COURSEWORK</p><h2>Assignments</h2><p>Official HAC records and personal entries are labeled separately.</p></div><button id="hac-add-manual" class="hac-grade-button hac-grade-button-primary">Add assignment</button></div>'+renderList(assignments);}
  if(view==='upcoming'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">WHAT’S NEXT</p><h2>Upcoming assignments</h2><p>Unscored work with a future due date.</p></div></div>'+renderList(upcoming);}
  if(view==='gpa'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">ACADEMIC PERFORMANCE</p><h2>GPA planner</h2><p>Set each course’s credit and level to calculate weighted and unweighted estimates. These are estimates, not official transcript GPA.</p></div></div><div class="hac-gpa-table"><div class="hac-gpa-head"><span>Course</span><span>Grade</span><span>Credits</span><span>Level</span></div>'+courses.map((c,i)=>'<div class="hac-gpa-row"><span>'+esc(c.name)+'</span><b>'+(gradeOf(c)==null?'—':gradeOf(c).toFixed(1)+'%')+'</b><input aria-label="Credits for '+esc(c.name)+'" type="number" min="0" step=".5" value="1" data-credit="'+i+'"><select aria-label="Course level for '+esc(c.name)+'" data-level="'+i+'"><option value="regular">Regular</option><option value="honors">Honors</option><option value="ap">AP / AICE / Dual Enrollment</option></select></div>').join('')+'</div><p id="hac-gpa-result" class="hac-gpa-result">Enter course credits and levels, then calculate.</p><button id="hac-calc-gpa" class="hac-grade-button hac-grade-button-primary">Calculate weighted & unweighted GPA</button><p class="hac-workspace-note">Uses a standard 4.0 scale (A=4, B=3, C=2, D=1; +/− bands) with +0.5 Honors and +1.0 AP. Your district’s official weighting may differ.</p>';}
  if(view==='transcript'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">ACADEMIC HISTORY</p><h2>Transcript & credits</h2><p>Current course grades are shown below. Official historical credits require transcript data from HAC.</p></div></div>'+courses.map(c=>'<article class="hac-workspace-row"><div><strong>'+esc(c.name)+'</strong><small>Current course · transcript credit not supplied in current HAC snapshot</small></div><b>'+(gradeOf(c)==null?'—':gradeOf(c).toFixed(1)+'%')+'</b></article>').join('')+'<p class="hac-workspace-note">No historical transcript or earned-credit records were included in the current data response. They will appear here once the source is connected.</p>';}
  if(view==='reports'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">SCHOOL DOCUMENTS</p><h2>Report cards & progress reports</h2><p>Report documents are not included in the current grade snapshot.</p></div></div><div class="hac-workspace-empty">No report-card or progress-report files were returned by the current HAC integration.</div>';}
  if(view==='settings'){host.innerHTML='<div class="hac-workspace-heading"><div><p class="hac-grade-eyebrow">PREFERENCES</p><h2>Settings</h2><p>Manage local planning data and your dashboard.</p></div></div><div class="hac-workspace-settings"><article><strong>Manual assignments</strong><p>Saved only in this browser. They never change official HAC records.</p><button id="hac-clear-manual" class="hac-grade-button">Clear manual assignments</button></article><article><strong>HAC connection</strong><p>Use the existing refresh control below to update your school records.</p></article></div>';}
  host.querySelector('#hac-add-manual')?.addEventListener('click',()=>openEditor());
  host.querySelectorAll('[data-edit-manual]').forEach(b=>b.addEventListener('click',()=>openEditor(read().find(a=>a.id===b.dataset.editManual))));
  host.querySelectorAll('[data-delete-manual]').forEach(b=>b.addEventListener('click',()=>{save(read().filter(a=>a.id!==b.dataset.deleteManual));render(view)}));
  host.querySelector('#hac-calc-gpa')?.addEventListener('click',()=>{
   let total=0,weighted=0,credits=0;
   const points=n=>n>=90?4:n>=80?3:n>=70?2:n>=60?1:0;
   courses.forEach((c,i)=>{const g=gradeOf(c);const cr=Number(host.querySelector('[data-credit="'+i+'"]')?.value||0);const level=host.querySelector('[data-level="'+i+'"]')?.value||'regular';if(g==null||cr<=0)return;const p=points(g);total+=p*cr;weighted+=(p+(level==='ap'?1:level==='honors'?.5:0))*cr;credits+=cr;});
   host.querySelector('#hac-gpa-result').textContent=credits?('Unweighted GPA: '+(total/credits).toFixed(2)+' · Weighted GPA: '+(weighted/credits).toFixed(2)+' · Credits counted: '+credits):'Enter valid grades and positive credits.';
  });
  host.querySelector('#hac-clear-manual')?.addEventListener('click',()=>{if(confirm('Delete all locally saved manual assignments?')){save([]);render('settings')}});
 };
 const openEditor=(existing=null)=>{
  const form=document.createElement('div');form.className='hac-manual-editor';
  form.innerHTML='<form id="hac-manual-form"><h3>'+(existing?'Edit':'Add')+' manual assignment</h3><label>Assignment name<input name="name" maxlength="120" required></label><label>Course<select name="course">'+courses.map(c=>'<option>'+esc(c.name)+'</option>').join('')+'</select></label><label>Category<input name="category" maxlength="60" placeholder="Homework, Quiz, Test"></label><label>Due date<input name="dateDue" type="date"></label><label>Points earned<input name="earned" type="number" min="0" step="any"></label><label>Points possible<input name="possible" type="number" min="0.01" step="any"></label><div class="hac-manual-actions"><button class="hac-grade-button hac-grade-button-primary" type="submit">Save manual assignment</button><button class="hac-grade-button" type="button" id="hac-cancel-manual">Cancel</button></div></form>';
  host.prepend(form);const f=form.querySelector('form');
  if(existing)for(const [k,v] of Object.entries(existing)){const input=f.elements.namedItem(k);if(input)input.value=v??''}
  form.querySelector('#hac-cancel-manual').onclick=()=>form.remove();
  f.onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));const earned=d.earned===''?null:Number(d.earned),possible=d.possible===''?null:Number(d.possible);const item={...existing,...d,id:existing?.id||'manual-'+crypto.randomUUID(),source:'Manual',earned,possible};save(existing?read().map(a=>a.id===existing.id?item:a):[...read(),item]);render('assignments')};
 };
 nav.addEventListener('click',e=>{const b=e.target.closest('button[data-view]');if(b)render(b.dataset.view)});
 render('overview');
}
