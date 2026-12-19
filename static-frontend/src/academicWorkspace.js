const MANUAL_KEY='hacplus.manual-assignments.v1';
const SEEN_KEY='hacplus.recently-seen.v1';
const PREF_KEY='hacplus.preferences.v1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback))}catch{return fallback}};
const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
const val=v=>v&&typeof v==='object'?(v.provenance==='missing'||v.kind==='blank'?null:v.value??v.raw??null):v;
const gradeOf=c=>{const n=Number(val(c?.grade??c?.average));return Number.isFinite(n)?n:null};
const levelOf=name=>/\bAP\b|Advanced Placement|AICE|Dual Enrollment/i.test(name)?'ap':/\bHon(?:ors)?\b/i.test(name)?'honors':'regular';
const gradeBand=n=>n>=90?'a':n>=80?'b':n>=70?'c':n>=60?'d':'f';
const dateValue=a=>a.dateDue?.iso||a.dateDue?.raw||a.dateDueISO||a.dateDueText||a.dateAssigned?.iso||a.dateAssigned?.raw||'';
const stableId=a=>String(a.id||[a.course,a.name,dateValue(a),val(a.score),val(a.totalPoints)].join('|'));
const gradeScore=a=>{const earned=val(a.score?.earned??a.earned),possible=val(a.score?.possible??a.possible),pct=val(a.percentage??a.percent);return earned!=null&&possible!=null?earned+' / '+possible:pct!=null?pct+'%':earned!=null?earned:'N/A'};
export function mountAcademicWorkspace(root,snapshot){
 const shell=root.querySelector('.hac-grade-content');if(!shell)return;
 const courses=(Array.isArray(snapshot?.courses)?snapshot.courses:[]).filter(c=>c&&c.name&&!/^unassigned course$/i.test(c.name));
 const manual=read(MANUAL_KEY,[]);
 const prefs=read(PREF_KEY,{theme:'midnight',colors:{a:'#14b8a6',b:'#60a5fa',c:'#f59e0b',d:'#f97316',f:'#ef4444'}});
 const all=courses.flatMap(c=>(c.assignments||[]).map(a=>({...a,course:c.name,source:'HAC',dateDueText:a.dateDue?.raw??a.dateDue??'',dateDueISO:a.dateDue?.iso??a.dateDue??'',earned:val(a.score?.earned),possible:val(a.score?.possible),percent:val(a.percentage)}))).concat(manual.map(a=>({...a,source:'Manual',dateDueText:a.dateDue||'',dateDueISO:a.dateDue||'',course:a.course||'Manual'})));
 const seen=new Set(read(SEEN_KEY,[]));
 const newGraded=all.filter(a=>(a.earned!=null||a.percent!=null||a.score?.earned?.value!=null)&&!seen.has(stableId(a))).sort((a,b)=>String(dateValue(b)).localeCompare(String(dateValue(a))));
 const upcoming=all.filter(a=>{const d=Date.parse(dateValue(a));return Number.isFinite(d)&&d>=Date.now()&&a.earned==null&&a.percent==null});
 const name=(snapshot?.student?.name||snapshot?.student_name||snapshot?.studentName||'there').split(' ')[0];
 shell.querySelectorAll(':scope > .hac-grade-hero,:scope > .hac-grade-snapshot,:scope > .hac-grade-checked,:scope > .hac-grade-course-section,:scope > .hac-grade-whatif,:scope > #dashboard-status,:scope > .hac-grade-footer').forEach(el=>el.hidden=true);
 const nav=document.createElement('nav');nav.className='hac-app-dock';nav.setAttribute('aria-label','Main navigation');
 nav.innerHTML='<button data-tab="home" class="active" aria-label="Home"><span>⌂</span><small>Home</small></button><button data-tab="courses" aria-label="Courses"><span>▤</span><small>Courses</small></button><button data-tab="calendar" aria-label="Calendar"><span>▦</span><small>Calendar</small></button><button data-tab="settings" aria-label="Settings"><span>⚙</span><small>Settings</small></button>';
 const panel=document.createElement('section');panel.className='hac-app-view';panel.id='hac-app-view';
 const syncMount=shell.querySelector('#hac-sync-mount');
 shell.replaceChildren(panel,nav);
 if(syncMount)panel.append(syncMount);
 const gpaPoints=n=>n>=90?4:n>=80?3:n>=70?2:n>=60?1:0;
 const counted=courses.filter(c=>gradeOf(c)!=null);
 const unweightedGpa=counted.length?counted.reduce((sum,c)=>sum+gpaPoints(gradeOf(c)),0)/counted.length:null;
 const weightedGpa=counted.length?counted.reduce((sum,c)=>sum+gpaPoints(gradeOf(c))+(levelOf(c.name)==='ap'?1:levelOf(c.name)==='honors'?.5:0),0)/counted.length:null;
 const gradeColor=n=>prefs.colors[gradeBand(n)]||prefs.colors.a;
 const gradePill=n=>n==null?'<span class="hac-app-grade na">—</span>':'<span class="hac-app-grade" style="--grade-color:'+gradeColor(n)+'">'+n.toFixed(1)+'%</span>';
 const heading=(eyebrow,title,sub='')=>'<header class="hac-app-heading"><span>'+esc(eyebrow)+'</span><h1>'+title+'</h1>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</header>';
 const assignmentCard=a=>'<article class="hac-app-assignment"><div><b>'+esc(a.name||'Untitled assignment')+'</b><small>'+esc(a.course)+' · '+esc(a.category||'Assignment')+' · '+esc(dateValue(a)||'No date')+' · '+(a.source||'HAC')+'</small></div><strong>'+esc(gradeScore(a))+'</strong></article>';
 const markSeen=items=>{const ids=items.map(stableId);write(SEEN_KEY,[...new Set([...seen,...ids])].slice(-1500));};
 const show=(tab,courseIndex=null)=>{
  nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  if(tab==='home'){
   const visible=newGraded;markSeen(visible);
   panel.innerHTML=heading('HAC+ · YOUR SCHOOL','Welcome'+(name==='there'?'':', '+esc(name)))+'<section class="hac-app-section"><div class="hac-app-section-title"><h2>Recently graded</h2><span>NEW</span></div>'+(visible.length?'<div class="hac-recent-viewport"><div class="hac-recent-track">'+visible.concat(visible).map(a=>'<article class="hac-recent-card"><div><b>'+esc(a.name)+'</b><small>'+esc(a.course)+'</small></div><strong>'+esc(gradeScore(a))+'</strong></article>').join('')+'</div></div>':'<p class="hac-app-empty">You’re all caught up. Newly graded assignments will appear here.</p>')+'</section><section class="hac-app-section"><div class="hac-app-section-title"><h2>Upcoming assignments</h2><button data-open="calendar">View all ›</button></div>'+(upcoming.length?upcoming.slice(0,5).map(assignmentCard).join(''):'<p class="hac-app-empty">No upcoming ungraded assignments found.</p>')+'</section>';
   const track=panel.querySelector('.hac-recent-track');if(track&&visible.length>2&&!matchMedia('(prefers-reduced-motion: reduce)').matches){track.classList.add('auto-scroll');}
  }
  if(tab==='courses'&&courseIndex==null){
   panel.innerHTML=heading('YOUR CLASSES','Courses','Choose a course to view its current grade and every assignment.')+'<section class="hac-gpa-summary"><div><small>UNWEIGHTED GPA</small><b>'+(unweightedGpa==null?'—':unweightedGpa.toFixed(2))+'</b></div><div><small>WEIGHTED GPA</small><b>'+(weightedGpa==null?'—':weightedGpa.toFixed(2))+'</b></div><p>Estimated on a 4.0 scale. AP courses receive +1.0 and Honors +0.5 based on course names. Each course currently counts as 1 credit.</p></section><div class="hac-app-course-list">'+courses.map((c,i)=>'<button class="hac-app-course" data-course="'+i+'"><span><b>'+esc(c.name.replace(/^\s*\d+\s*-\s*\d+\s*/,''))+'</b><small>'+(c.assignments?.length||0)+' assignments</small></span>'+gradePill(gradeOf(c))+'<i>›</i></button>').join('')+'</div>';
  }
  if(tab==='courses'&&courseIndex!=null){
   const c=courses[courseIndex];if(!c)return show('courses');
   panel.innerHTML='<button class="hac-app-back" data-back>‹ All courses</button>'+heading('COURSE DETAILS',esc(c.name.replace(/^\s*\d+\s*-\s*\d+\s*/,'')),all.filter(a=>a.course===c.name).length+' assignments')+'<div class="hac-app-course-grade">'+gradePill(gradeOf(c))+'<span>Current grade</span></div><h2 class="hac-app-subheading">All assignments</h2>'+(all.some(a=>a.course===c.name)?all.filter(a=>a.course===c.name).map(a=>assignmentCard(a)).join(''):'<p class="hac-app-empty">No assignments were returned for this course.</p>');
  }
  if(tab==='calendar'){
   panel.innerHTML=heading('YOUR WORK','Upcoming assignments','Due dates and ungraded work.')+(upcoming.length?upcoming.sort((a,b)=>String(dateValue(a)).localeCompare(String(dateValue(b)))).map(assignmentCard).join(''):'<p class="hac-app-empty">No upcoming ungraded assignments found.</p>');
  }
  if(tab==='settings'){
   const syncMount=shell.querySelector('#hac-sync-mount');
   panel.innerHTML=heading('PERSONALIZE','Settings','Make HAC+ feel the way you want.')+'<section class="hac-settings-group"><h2>App theme</h2><div class="hac-theme-grid">'+[['midnight','Midnight'],['aurora','Aurora'],['slate','Slate'],['light','Light']].map(([v,l])=>'<button data-theme="'+v+'" class="'+(prefs.theme===v?'selected':'')+'"><i class="theme-swatch '+v+'"></i>'+l+'</button>').join('')+'</div></section><section class="hac-settings-group"><h2>Grade colors</h2>'+[['a','A · 90–100'],['b','B · 80–89'],['c','C · 70–79'],['d','D · 60–69'],['f','F · Below 60']].map(([k,l])=>'<label class="hac-color-setting">'+l+'<input type="color" data-color="'+k+'" value="'+esc(prefs.colors[k])+'"></label>').join('')+'</section><section class="hac-settings-group"><h2>Recently graded</h2><p>Assignments appear once when first graded. Reset to show the current graded assignments again.</p><button class="hac-app-secondary" data-reset-seen>Reset recently graded</button></section><section class="hac-settings-group"><h2>Manual assignments</h2><p>Personal entries are kept separate from official HAC records.</p><button class="hac-app-primary" data-add-manual>Add manual assignment</button></section><section class="hac-settings-group"><h2>HAC connection</h2><div id="hac-sync-slot"></div></section>';
  }
  if(syncMount){const slot=panel.querySelector('#hac-sync-slot');if(tab==='settings'&&slot)slot.append(syncMount);else panel.append(syncMount);}
 };
 nav.addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b)show(b.dataset.tab);});
 panel.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.tab)show(b.dataset.tab);
  if(b.dataset.open)show(b.dataset.open);
  if(b.dataset.course!=null)show('courses',Number(b.dataset.course));
  if(b.hasAttribute('data-back'))show('courses');
  if(b.dataset.theme){prefs.theme=b.dataset.theme;write(PREF_KEY,prefs);applyTheme();show('settings');}
  if(b.hasAttribute('data-reset-seen')){write(SEEN_KEY,[]);location.reload();}
  if(b.hasAttribute('data-add-manual'))openManualEditor();
 });
 panel.addEventListener('change',e=>{if(e.target.dataset.color){prefs.colors[e.target.dataset.color]=e.target.value;write(PREF_KEY,prefs);applyTheme();}});
 function applyTheme(){document.documentElement.dataset.hacTheme=prefs.theme;document.documentElement.style.setProperty('--hac-app-a',prefs.colors.a);}
 function openManualEditor(){
  const wrap=document.createElement('div');wrap.className='hac-manual-modal';wrap.innerHTML='<form><button type="button" class="close">×</button><h2>Add manual assignment</h2><label>Assignment<input name="name" required maxlength="120"></label><label>Course<select name="course">'+courses.map(c=>'<option>'+esc(c.name)+'</option>').join('')+'</select></label><label>Category<input name="category" placeholder="Homework, quiz, test"></label><label>Due date<input name="dateDue" type="date"></label><label>Points earned<input name="earned" type="number" step="any"></label><label>Points possible<input name="possible" type="number" step="any"></label><button class="hac-app-primary">Save manual assignment</button></form>';
  document.body.append(wrap);wrap.querySelector('.close').onclick=()=>wrap.remove();wrap.querySelector('form').onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));manual.push({...d,id:'manual-'+crypto.randomUUID(),earned:d.earned===''?null:Number(d.earned),possible:d.possible===''?null:Number(d.possible)});write(MANUAL_KEY,manual);wrap.remove();show('settings');};
 }
 applyTheme();show('home');
}
