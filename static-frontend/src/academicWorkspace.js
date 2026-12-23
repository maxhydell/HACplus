const MANUAL_KEY='hacplus.manual-assignments.v1';
const SEEN_KEY='hacplus.recently-seen.v1';
const NOTIFIED_KEY='hacplus.grade-notification-baseline.v1';
const PREF_KEY='hacplus.preferences.v1';
const HIDDEN_COURSES_KEY='hacplus.hidden-courses.v1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback))}catch{return fallback}};
const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
const val=v=>v&&typeof v==='object'?(v.provenance==='missing'||v.kind==='blank'?null:v.value??v.raw??null):v;
const gradeOf=c=>{const raw=val(c?.grade??c?.average);if(raw==null||raw==='')return null;const n=Number(raw);return Number.isFinite(n)?n:null};
const levelOf=name=>/\bAP\b|Advanced Placement|AICE|Dual Enrollment/i.test(name)?'ap':/\bHon(?:ors)?\b/i.test(name)?'honors':'regular';
const gradeBand=n=>n>=90?'a':n>=80?'b':n>=70?'c':n>=60?'d':'f';
const dateValue=a=>a.dateDue?.iso||a.dateDue?.raw||a.dateDueISO||a.dateDueText||a.dateAssigned?.iso||a.dateAssigned?.raw||'';
const stableId=a=>String(a.id||[a.course,a.name,dateValue(a),val(a.score),val(a.totalPoints)].join('|'));
const gradeScore=a=>{const earned=val(a.score?.earned??a.earned),possible=val(a.score?.possible??a.possible),pct=val(a.percentage??a.percent);return earned!=null&&possible!=null?earned+' / '+possible:pct!=null?pct+'%':earned!=null?earned:'N/A'};
export function mountAcademicWorkspace(root,snapshot,config={}){
 const shell=root.querySelector('.hac-grade-content');if(!shell)return;
 const courses=(Array.isArray(snapshot?.courses)?snapshot.courses:[]).filter(c=>c&&c.name&&!/^unassigned course$/i.test(c.name));
 const manual=read(MANUAL_KEY,[]);
 const hiddenCourses=new Set(read(HIDDEN_COURSES_KEY,[]));
 const saveStudentPreferences=async()=>{
  const hidden=[...hiddenCourses],seenIds=[...seen].slice(-3000);
  write(HIDDEN_COURSES_KEY,hidden);write(SEEN_KEY,seenIds);
  const token=localStorage.getItem('hacplus.student-session.v1');
  if(!token||!config?.supabaseUrl||!config?.supabaseAnonKey)return;
  try{
   const response=await fetch(config.supabaseUrl+'/functions/v1/hac-fetch',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.supabaseAnonKey,Authorization:'Bearer '+config.supabaseAnonKey},body:JSON.stringify({student_preferences:true,access_token:token,hidden_courses:hidden,seen_grades:seenIds}),cache:'no-store',credentials:'omit'});
   const data=await response.json();if(!response.ok||!data?.ok)throw new Error(data?.error?.message||'Preference sync failed');
  }catch(error){console.warn('[HAC+] Could not sync student preferences.',error);}
 };
 const saveHiddenCourses=()=>saveStudentPreferences();
 const loadStudentPreferences=async()=>{
  const token=localStorage.getItem('hacplus.student-session.v1');
  if(!token||!config?.supabaseUrl||!config?.supabaseAnonKey)return false;
  try{
   const response=await fetch(config.supabaseUrl+'/functions/v1/hac-fetch',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.supabaseAnonKey,Authorization:'Bearer '+config.supabaseAnonKey},body:JSON.stringify({student_preferences:true,access_token:token}),cache:'no-store',credentials:'omit'});
   const data=await response.json();if(!response.ok||!data?.ok)return false;
   if(Array.isArray(data.hidden_courses)){hiddenCourses.clear();data.hidden_courses.filter(x=>typeof x==='string').forEach(x=>hiddenCourses.add(x));write(HIDDEN_COURSES_KEY,[...hiddenCourses]);}
   if(Array.isArray(data.seen_grades)){
    const merged=new Set([...data.seen_grades.filter(x=>typeof x==='string'),...seen]);
    seen.clear();merged.forEach(x=>seen.add(x));write(SEEN_KEY,[...seen].slice(-3000));
    if(merged.size!==data.seen_grades.length)await saveStudentPreferences();
   }
   return true;
  }catch(error){console.warn('[HAC+] Could not load student preferences.',error);return false;}
 };
 const visibleCourses=courses.filter(c=>!hiddenCourses.has(c.name));
 const displayCourseName=name=>String(name||'').replace(/^\s*\d{5,}\s*-\s*\d+\s*/,'').trim();
 const prefs=read(PREF_KEY,{theme:'midnight',colors:{a:'#14b8a6',b:'#60a5fa',c:'#f59e0b',d:'#f97316',f:'#ef4444'}});
 const all=courses.flatMap(c=>(c.assignments||[]).map(a=>({...a,course:c.name,source:'HAC',dateDueText:a.dateDue?.raw??a.dateDue??'',dateDueISO:a.dateDue?.iso??a.dateDue??'',earned:val(a.score?.earned),possible:val(a.score?.possible),percent:val(a.percentage)}))).concat(manual.map(a=>({...a,source:'Manual',dateDueText:a.dateDue||'',dateDueISO:a.dateDue||'',course:a.course||'Manual'})));
 const seen=new Set(read(SEEN_KEY,[]));
 let newGraded=all.filter(a=>(a.earned!=null||a.percent!=null||a.score?.earned?.value!=null)&&!seen.has(stableId(a))).sort((a,b)=>String(dateValue(b)).localeCompare(String(dateValue(a))));
 const refreshNewGraded=()=>{newGraded=all.filter(a=>(a.earned!=null||a.percent!=null||a.score?.earned?.value!=null)&&!seen.has(stableId(a))).sort((a,b)=>String(dateValue(b)).localeCompare(String(dateValue(a))));};
 const upcoming=all.filter(a=>{const d=Date.parse(dateValue(a));return Number.isFinite(d)&&d>=Date.now()&&a.earned==null&&a.percent==null});
 const name=(snapshot?.student?.name||snapshot?.student_name||snapshot?.studentName||'there').split(' ')[0];
 shell.querySelectorAll(':scope > .hac-grade-hero,:scope > .hac-grade-snapshot,:scope > .hac-grade-checked,:scope > .hac-grade-course-section,:scope > .hac-grade-whatif,:scope > #dashboard-status,:scope > .hac-grade-footer').forEach(el=>el.hidden=true);
 const nav=document.createElement('nav');nav.className='hac-app-dock';nav.setAttribute('aria-label','Main navigation');
 nav.innerHTML='<button data-tab="home" class="active" aria-label="Home" title="Home"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 22.2 22 7.7a3 3 0 0 1 4 0l17 14.5a2.5 2.5 0 0 1-3.2 3.8L38 24.7V40a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V24.7l-1.8 1.3A2.5 2.5 0 1 1 5 22.2Z"/><path d="M19 43V30a5 5 0 0 1 10 0v13" fill="var(--hac-dock-cutout,#172235)"/></svg></button><button data-tab="courses" aria-label="Courses" title="Courses"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M7 12h34M7 24h34M7 36h34" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/></svg></button><button data-tab="calendar" aria-label="Calendar" title="Calendar"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="7" y="10" width="34" height="32" rx="4" fill="none" stroke="currentColor" stroke-width="4.5"/><path d="M16 5v10M32 5v10M8 19h32" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/></svg></button><button data-tab="settings" aria-label="Settings" title="Settings"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="m20 3 8 0 1.5 5.1a16 16 0 0 1 3.7 1.5l4.8-2.2 5.7 5.7-2.2 4.8a16 16 0 0 1 1.5 3.7L48 23v8l-5.1 1.5a16 16 0 0 1-1.5 3.7l2.2 4.8-5.7 5.7-4.8-2.2a16 16 0 0 1-3.7 1.5L28 51h-8l-1.5-5.1a16 16 0 0 1-3.7-1.5L10 46.6l-5.7-5.7 2.2-4.8A16 16 0 0 1 5 32.4L0 31v-8l5.1-1.5a16 16 0 0 1 1.5-3.7l-2.2-4.8 5.7-5.7 4.8 2.2a16 16 0 0 1 3.7-1.5L20 3Z" transform="translate(3 -2) scale(.88)"/><circle cx="24" cy="24" r="7" fill="var(--hac-dock-cutout,#172235)"/></svg></button>';
 const panel=document.createElement('section');panel.className='hac-app-view';panel.id='hac-app-view';
 const syncMount=shell.querySelector('#hac-sync-mount');
 shell.replaceChildren(panel,nav);
 if(syncMount)panel.append(syncMount);
 const gpaPoints=n=>{const rounded=Math.round(n);return rounded>=90?4:rounded>=80?3:rounded>=70?2:rounded>=60?1:0;};
 const gradeColor=n=>prefs.colors[gradeBand(n)]||prefs.colors.a;
 const formatGrade=n=>prefs.roundGrades===false?Number(n).toFixed(1):String(Math.round(Number(n)));
 const assignmentPercent=a=>{
  const earnedRaw=val(a.score?.earned??a.earned),possibleRaw=val(a.score?.possible??a.possible),pctRaw=val(a.percentage??a.percent);
  const earned=Number(earnedRaw),possible=Number(possibleRaw),pct=Number(pctRaw);
  if(earnedRaw!=null&&possibleRaw!=null&&Number.isFinite(earned)&&Number.isFinite(possible)&&possible>0)return 100*earned/possible;
  if(pctRaw!=null&&Number.isFinite(pct))return pct;
  return null;
 };
 const gradedIds=all.filter(a=>assignmentPercent(a)!=null).map(stableId);
 const notifiedState=read(NOTIFIED_KEY,null);
 if(notifiedState===null){write(NOTIFIED_KEY,gradedIds);}
 else{
  const previous=new Set(notifiedState);
  const additions=all.filter(a=>assignmentPercent(a)!=null&&!previous.has(stableId(a)));
  if(additions.length&&prefs.notifications?.grades!==false&&'Notification' in window&&Notification.permission==='granted'){
   const first=additions[0],body=additions.length===1?displayCourseName(first.name)+' · '+displayCourseName(first.course):additions.map(a=>displayCourseName(a.name)).slice(0,3).join(', ');
   try{const n=new Notification('New grade added',{body,tag:'hacplus-new-grades'});n.onclick=()=>{window.focus();show('home');n.close();};}catch(error){console.warn('[HAC+] Could not display grade notification.',error);}
  }
  write(NOTIFIED_KEY,gradedIds);
 }
 const gradeColorStyle=n=>n==null||!Number.isFinite(Number(n))?'':' style="--grade-color:'+gradeColor(Number(n))+'"';
 const classify=a=>{
  // HAC labels both categories as an "Assessment"; test the specific category first.
  const category=[a.category,a.assignmentType,a.assignment_type,a.gradeCategory,a.grade_category,a.categoryName,a.category_name,a.type].filter(Boolean).join(' ').toLowerCase();
  const name=String(a.name||a.title||'').toLowerCase();
  if(/\bformative\b/.test(category))return 'formative';
  if(/\bsummative\b/.test(category))return 'summative';
  // Only use assignment-name hints when HAC did not provide an explicit category.
  if(/\b(formative|homework|practice|classwork|bell\s*work|warm\s*up)\b/.test(category+' '+name))return 'formative';
  if(/\b(summative|test|exam|quiz|unit\s*test|progress\s*check)\b/.test(category+' '+name))return 'summative';
  return 'other';
 };
 const quarterOf=a=>{const d=new Date(dateValue(a));if(!Number.isFinite(d.getTime()))return 0;const m=d.getMonth();return m>=7&&m<=9?1:m>=10?2:m<=2?3:4;};
 const currentQuarter=()=>{const m=new Date().getMonth();return m>=7&&m<=9?1:m>=10?2:m<=2?3:4;};
 // GPA is semester-based: Q1+Q2 for semester 1, Q3+Q4 for semester 2.
 const semesterQuarterPair=currentQuarter()<=2?[1,2]:[3,4];
 const semesterGradeFor=(course,q)=>{
  const items=all.filter(a=>a.course===course.name&&quarterOf(a)===q);
  const totals={summative:{earned:0,possible:0},formative:{earned:0,possible:0}};
  items.forEach(a=>{
   const kind=classify(a);
   if(kind!=='summative'&&kind!=='formative')return;
   const weightRaw=val(a.weight),weight=weightRaw==null?1:Number(weightRaw);
   if(!Number.isFinite(weight)||weight<=0)return; // HAC zero-weight/exempt work is excluded.
   const rawEarned=Number(val(a.score?.earned??a.score??a.earned));
   const rawPossible=Number(val(a.score?.possible??a.totalPoints??a.possible));
   const hacEarned=Number(val(a.weightedScore)),hacPossible=Number(val(a.weightedTotalPoints));
   const pct=assignmentPercent(a);
   let earned=Number.isFinite(hacEarned)?hacEarned:Number.isFinite(rawEarned)?rawEarned*weight:NaN;
   let possible=Number.isFinite(hacPossible)?hacPossible:Number.isFinite(rawPossible)&&rawPossible>0?rawPossible*weight:NaN;
   if((!Number.isFinite(earned)||!Number.isFinite(possible)||possible<=0)&&pct!=null){possible=100*weight;earned=pct*weight;}
   if(Number.isFinite(earned)&&Number.isFinite(possible)&&possible>0){totals[kind].earned+=earned;totals[kind].possible+=possible;}
  });
  const sum=totals.summative.possible?100*totals.summative.earned/totals.summative.possible:null;
  const form=totals.formative.possible?100*totals.formative.earned/totals.formative.possible:null;
  const sumWeight=Number(val(course.weights?.summative)),formWeight=Number(val(course.weights?.formative));
  return sum!=null&&form!=null&&Number.isFinite(sumWeight)&&Number.isFinite(formWeight)
   ?(sum*sumWeight+form*formWeight)/(sumWeight+formWeight)
   :sum??form;
 };
 const semesterGradeForCourse=course=>{
  const grades=semesterQuarterPair.map(q=>semesterGradeFor(course,q));
  // Do not substitute a single quarter for a semester grade.
  return grades.every(n=>n!=null&&Number.isFinite(n))?(grades[0]+grades[1])/2:null;
 };
 const counted=courses.map(c=>({course:c,grade:semesterGradeForCourse(c)})).filter(x=>x.grade!=null);
 const unweightedGpa=counted.length?counted.reduce((sum,x)=>sum+gpaPoints(x.grade),0)/counted.length:null;
 const weightedGpa=counted.length?counted.reduce((sum,x)=>sum+gpaPoints(x.grade)+(levelOf(x.course.name)==='ap'?1:levelOf(x.course.name)==='honors'?.5:0),0)/counted.length:null;
 let selectedQuarter=currentQuarter(),selectedCourseIndex=null;
 let predictionMode=false,predictionCourseIndex=null,predictionOverrides=new Map(),predictionAdds=[];

 const gradePill=n=>n==null?'<span class="hac-app-grade na">—</span>':'<span class="hac-app-grade" style="--grade-color:'+gradeColor(n)+'">'+formatGrade(n)+'%</span>';
 const heading=(eyebrow,title,sub='')=>'<header class="hac-app-heading"><span>'+esc(eyebrow)+'</span><h1>'+title+'</h1>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</header>';

 const serviceHoursRaw=snapshot?.demographics||{};
 const parseHours=value=>{const raw=value&&typeof value==='object'?(value.value??value.raw??''):value;const match=String(raw??'').match(/^\s*(\d+(?:\.\d+)?)/);const n=match?Number(match[1]):0;return Number.isFinite(n)?n:0;};
 const volunteerHours=parseHours(serviceHoursRaw.volunteerHours),paidHours=parseHours(serviceHoursRaw.paidHours);
 const SERVICE_GOAL_KEY='hacplus.community-service-goal.v1',SERVICE_LAST_KEY='hacplus.community-service-last.v1';
 const storedGoal=Number(read(SERVICE_GOAL_KEY,100));let serviceGoal=Number.isFinite(storedGoal)&&storedGoal>0?Math.min(10000,storedGoal):100;
 const previousHours=read(SERVICE_LAST_KEY,null);
 const addedVolunteerHours=previousHours&&Number.isFinite(Number(previousHours.volunteer))?Math.max(0,volunteerHours-Number(previousHours.volunteer)):0;
 const addedPaidHours=previousHours&&Number.isFinite(Number(previousHours.paid))?Math.max(0,paidHours-Number(previousHours.paid)):0;
 write(SERVICE_LAST_KEY,{volunteer:volunteerHours,paid:paidHours,checkedAt:snapshot?.source_checked_at||new Date().toISOString()});
 const serviceHoursMarkup=()=>{const progress=Math.min(100,Math.max(0,volunteerHours/serviceGoal*100));const fmt=n=>n.toFixed(2);const delta=addedVolunteerHours>0||addedPaidHours>0?'<p class="hac-service-delta">↗ Updated since your last HAC sync'+(addedVolunteerHours>0?' · +'+fmt(addedVolunteerHours)+' volunteer':'')+(addedPaidHours>0?' · +'+fmt(addedPaidHours)+' paid':'')+'</p>':'';return '<section class="hac-app-section hac-service-goal-card"><div class="hac-app-section-title"><div><h2>Community service</h2><small>Track your hours toward your goal.</small></div><button type="button" class="hac-service-goal-button" data-service-goal>'+(localStorage.getItem(SERVICE_GOAL_KEY)!==null?'Edit goal':'Set goal')+'</button></div><div class="hac-service-hours-grid"><article><span>Volunteer hours</span><strong>'+fmt(volunteerHours)+'</strong></article><article><span>Paid hours</span><strong>'+fmt(paidHours)+'</strong></article></div><div class="hac-service-progress-heading"><span>Volunteer-hour goal</span><strong>'+fmt(volunteerHours)+' / '+fmt(serviceGoal)+' hrs</strong></div><div class="hac-service-progress" role="progressbar" aria-label="Volunteer hours toward goal" aria-valuemin="0" aria-valuemax="'+serviceGoal+'" aria-valuenow="'+Math.min(volunteerHours,serviceGoal)+'"><i style="width:'+progress.toFixed(2)+'%"></i></div><div class="hac-service-goal-foot"><span>'+Math.round(progress)+'% complete</span><span>'+(volunteerHours>=serviceGoal?'Goal reached!':fmt(Math.max(0,serviceGoal-volunteerHours))+' hrs to go')+'</span></div>'+delta+'<div class="hac-service-milestones"><span class="'+(volunteerHours>=75?'is-reached':'')+'">75 · FMS scholarship</span><span class="'+(volunteerHours>=100?'is-reached':'')+'">100 · FAS scholarship</span><span class="'+(volunteerHours>=150?'is-reached':'')+'">150 · Competitive Commitment</span></div></section>';};
 const assignmentCard=a=>'<article class="hac-app-assignment"><div><b>'+esc(displayCourseName(a.name||'Untitled assignment'))+'</b><small>'+esc(displayCourseName(a.course))+' · '+esc(a.category||'Assignment')+' · '+esc(dateValue(a)||'No date')+' · '+(a.source||'HAC')+'</small></div><strong'+gradeColorStyle(assignmentPercent(a))+'>'+esc(gradeScore(a))+'</strong></article>';
 const markSeen=items=>{items.map(a=>a.id||stableId(a)).forEach(id=>seen.add(id));write(SEEN_KEY,[...seen].slice(-3000));saveStudentPreferences();refreshNewGraded();};
 let premiumStatusRequest = 0;
 let premiumEntitled = false;
 const isPremiumMember=()=>premiumEntitled;
 function showPremiumUpsell(feature){
  panel.querySelector('[data-premium-upsell]')?.remove();
  const wrap=document.createElement('div');wrap.className='hac-service-goal-dialog';wrap.dataset.premiumUpsell='true';
  wrap.innerHTML='<div class="hac-service-goal-modal" role="dialog" aria-modal="true" aria-labelledby="hac-premium-upsell-title"><h3 id="hac-premium-upsell-title">Unlock '+esc(feature)+'</h3><p>You’re not a Premium member yet. Subscribe or start your free trial, or use a one-time rewarded ad when ads become available.</p><div class="hac-service-goal-actions"><button type="button" data-upsell-close>Not now</button><button type="button" data-rewarded-ad-coming-soon disabled aria-disabled="true">Watch an ad · Coming soon</button><button type="button" data-upsell-premium>Explore Premium</button></div></div>';
  panel.append(wrap);
 }
 function celebratePremiumCheckout() {
  document.querySelector('[data-premium-confetti]')?.remove();
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
  const layer=document.createElement('div'); layer.className='hac-premium-confetti'; layer.dataset.premiumConfetti='true'; if(reduced)layer.dataset.reducedMotion='true'; layer.setAttribute('aria-hidden','true');
  const colors=['#9df246','#7fd8c8','#9baeff','#f5c96a','#e5edff'];
  for(let i=0;i<44;i++){const piece=document.createElement('span');piece.style.left=(Math.random()*100)+'vw';if(reduced)piece.style.top=(Math.random()*72+6)+'vh';piece.style.setProperty('--fall',(65+Math.random()*40)+'vh');piece.style.setProperty('--spin',(Math.random()*900-450)+'deg');piece.style.animationDelay=(Math.random()*280)+'ms';piece.style.backgroundColor=colors[i%colors.length];layer.append(piece);}
  document.body.append(layer);window.setTimeout(()=>layer.remove(),reduced?1500:2600);
 }

 async function referralRequest(action,extra={}){
  const token=localStorage.getItem('hacplus.student-session.v1');
  if(!token||!config?.supabaseUrl||!config?.supabaseAnonKey)throw new Error('Sign in to manage referrals.');
  const response=await fetch(config.supabaseUrl+'/functions/v1/hacplus-referrals',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.supabaseAnonKey,Authorization:'Bearer '+config.supabaseAnonKey},body:JSON.stringify({action,access_token:token,...extra}),cache:'no-store',credentials:'omit'});
  const data=await response.json();if(!response.ok||!data?.ok)throw new Error(data?.error||'Referral request failed.');return data;
 }
 async function loadReferralData(){
  const codeNode=panel.querySelector('[data-referral-code]'),titleNode=panel.querySelector('[data-referral-progress-title]'),fillNode=panel.querySelector('[data-referral-progress-fill]'),statusNode=panel.querySelector('[data-referral-status]');
  const pending=read('hacplus.pending-referral.v1','');
  if(!codeNode&&!pending)return;
  try{
   const data=await referralRequest(pending?'attribute':'summary',pending?{referral_code:pending}:{});
   if(data.code){write('hacplus.referral-code.v1',data.code);if(codeNode)codeNode.textContent=data.code;}
   if(pending){
    write('hacplus.pending-referral.v1','');
    const entitlement=await billingRequest('status');
    premiumEntitled=entitlement.premium===true;
   }
   const count=Number(data.qualified_referrals||0),progress=Number(data.milestone_progress||0);
   if(titleNode)titleNode.textContent=count+' successful referral'+(count===1?'':'s')+' · '+progress+'/3 toward your next 90-day reward';
   if(fillNode)fillNode.style.width=(progress/3*100)+'%';
   if(statusNode)statusNode.textContent=count+' verified referrals. '+(3-progress)+' more needed for your next 90-day Premium reward. '+Number(data.reward_days_earned||0)+' reward days earned to date.';
  }catch(error){if(statusNode)statusNode.textContent=error.message||'Referral information is temporarily unavailable.';}
 }

 async function billingRequest(action, extra = {}) {
  const token = localStorage.getItem('hacplus.student-session.v1');
  if (!token) throw new Error('Your HAC+ session is missing. Sign in again.');
  if (!config?.supabaseUrl || !config?.supabaseAnonKey) throw new Error('HAC+ billing is not configured yet.');
  const response = await fetch(config.supabaseUrl + '/functions/v1/hacplus-billing', {
   method: 'POST',
   headers: { 'Content-Type': 'application/json', apikey: config.supabaseAnonKey, Authorization: 'Bearer ' + config.supabaseAnonKey },
   body: JSON.stringify({ action, access_token: token, ...extra }),
   cache: 'no-store', credentials: 'omit'
  });
  let result;
  try { result = await response.json(); } catch { throw new Error('The billing service returned an unreadable response.'); }
  if (!response.ok || !result?.ok) throw new Error(result?.error || 'Could not complete the billing request.');
  return result;
 }
 async function refreshPremiumStatus(retries = 1) {
  const requestId=++premiumStatusRequest,statusNode=panel.querySelector('[data-premium-status]');
  if(!statusNode)return;
  statusNode.textContent='Checking your subscription…';
  const returnParams=new URLSearchParams(location.search),returnSession=returnParams.get('session_id');
  if(returnParams.get('checkout')==='success'&&returnSession){
   const celebrationKey='hacplus.premium-celebrated.'+returnSession;
   try{if(!sessionStorage.getItem(celebrationKey)){sessionStorage.setItem(celebrationKey,'1');celebratePremiumCheckout();}}catch{celebratePremiumCheckout();}
  }
  for(let attempt=0;attempt<retries;attempt++){
   try{
    const result=await billingRequest('status');
    if(requestId!==premiumStatusRequest||!panel.querySelector('[data-premium-status]'))return;
    const subscription=result.subscription||null,isPremium=result.premium===true,hasSubscription=!!subscription;premiumEntitled=isPremium;if(!isPremium)resetPremiumAppearance();
    const intervalLabel=subscription?.billing_interval==='year'?'Annual':subscription?'Monthly':'Referral reward';
    const stateLabel=result.premium_grant&&(!subscription||!['active','trialing'].includes(subscription.status))?'Premium reward active':subscription?.status==='trialing'?'Free trial active':subscription?.status==='active'?'Premium active':subscription?.status==='past_due'?'Payment needs attention':subscription?.status==='canceled'?'Subscription canceled':subscription?.status==='unpaid'?'Subscription unpaid':subscription?.status?subscription.status.replaceAll('_',' '):'No active subscription';
    const isCheckoutReturn=new URLSearchParams(location.search).get('checkout')==='success';statusNode.textContent=isPremium?stateLabel+' · '+intervalLabel:isCheckoutReturn?'Finishing your Premium activation…':stateLabel;statusNode.dataset.active=isPremium?'true':'false';
    const checkoutButton=panel.querySelector('[data-premium-checkout]'),trialButton=panel.querySelector('[data-premium-trial]'),trialSection=panel.querySelector('[data-premium-trial-section]'),portalButton=panel.querySelector('[data-premium-portal]'),memberPanel=panel.querySelector('[data-premium-member]'),enrollment=panel.querySelector('[data-premium-enrollment]'),sectionHeading=panel.querySelector('[data-premium-section-heading]');
    if(memberPanel)memberPanel.hidden=!hasSubscription&&!isPremium;const billingEmpty=panel.querySelector('[data-billing-empty]');if(billingEmpty)billingEmpty.hidden=hasSubscription||isPremium;if(enrollment)enrollment.hidden=isPremium;if(sectionHeading)sectionHeading.textContent=hasSubscription?'Your Premium membership':'Choose your plan';if(portalButton)portalButton.hidden=!hasSubscription;
    if(checkoutButton){checkoutButton.hidden=isPremium;checkoutButton.textContent='Continue to secure checkout →';}if(trialButton)trialButton.hidden=isPremium||result.trial_eligible!==true;if(trialSection)trialSection.hidden=isPremium||result.trial_eligible!==true;
    const memberState=panel.querySelector('[data-premium-member-state]'),memberPlan=panel.querySelector('[data-premium-member-plan]'),memberDate=panel.querySelector('[data-premium-member-date]'),memberNote=panel.querySelector('[data-premium-member-note]');
    const endValue=result.premium_grant&&(!subscription||!['active','trialing'].includes(subscription.status))?result.premium_grant:subscription?.status==='trialing'?subscription?.trial_end:subscription?.current_period_end;
    const endDate=endValue?new Date(endValue).toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'}):'';
    const willCancel=subscription?.cancel_at_period_end===true;
    if(memberState)memberState.textContent=stateLabel;if(memberPlan)memberPlan.textContent=intervalLabel+' Premium plan';
    if(memberDate){const label=subscription?.status==='trialing'?'Trial ends':willCancel?'Access ends':'Next billing date';memberDate.textContent=endDate?label+' · '+endDate:'Billing dates are available in your Stripe account.';}
    if(memberNote){memberNote.textContent=result.premium_grant&&(!subscription||!['active','trialing'].includes(subscription.status))&&endDate?'Your referral reward keeps Premium active through '+endDate+'.':subscription?.status==='trialing'&&endDate?'Your trial is active. Your selected plan will begin billing on '+endDate+' unless you cancel first.':willCancel&&endDate?'Your subscription is set to end. Premium remains available through '+endDate+'.':subscription?.status==='past_due'?'There is a payment issue. Update your payment method in Stripe to keep Premium active.':subscription?.status==='canceled'?'This subscription has ended. You can review billing details or choose a plan again.':isPremium&&endDate?'Your plan renews on '+endDate+'. You can manage or cancel it anytime.':'Manage payment details, invoices, or cancellation inside HAC+.';}
    const trial=panel.querySelector('[data-premium-trial-copy]'),trialHeading=panel.querySelector('[data-premium-trial-heading]');
    if(trialHeading)trialHeading.textContent='14-day free trial';
    if(trial)trial.textContent='No charge today. Your selected plan starts billing after 14 days unless canceled first.';
    const checkoutParams=new URLSearchParams(location.search);
    if(checkoutParams.get('checkout')==='success'&&isPremium){
     const welcome=panel.querySelector('[data-premium-welcome]');if(welcome&&!welcome.dataset.shown){welcome.dataset.shown='true';welcome.hidden=false;window.setTimeout(()=>{if(welcome.isConnected)welcome.hidden=true;},5000);}
    }
    if(checkoutParams.get('checkout')==='success'&&!isPremium&&attempt<retries-1){await new Promise(resolve=>setTimeout(resolve,1200));continue;}
     if(checkoutParams.get('checkout')==='success'&&!isPremium){statusNode.textContent='Payment received. Premium is still syncing—refresh this page in a moment.';}
    return;
   }catch(error){if(requestId!==premiumStatusRequest||!panel.querySelector('[data-premium-status]'))return;statusNode.textContent=error?.message||'Subscription status is temporarily unavailable.';statusNode.dataset.active='false';return;}
  }
 }
 async function loadBillingData() {
  const mount=panel.querySelector('[data-billing-controls]');
  if(!mount)return;
  mount.hidden=false;mount.innerHTML='<p class="hac-settings-note">Loading your billing details…</p>';
  try{
   const data=await billingRequest('billing_data');
   const sub=data.subscription||null,dateValue=sub?.trial_end||sub?.current_period_end;
   const dateLabel=dateValue?new Date(dateValue).toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'}):'Not available';
   const methods=(data.payment_methods||[]).map(pm=>'<article class="hac-billing-method"><span><b>'+esc((pm.brand||'Card').toUpperCase())+' •••• '+esc(pm.last4||'—')+'</b><small>Expires '+esc(String(pm.exp_month||'').padStart(2,'0'))+'/'+esc(pm.exp_year||'')+(pm.id===data.default_payment_method?' · Default':'')+'</small></span>'+(pm.id!==data.default_payment_method?'<button class="hac-app-secondary" data-billing-default="'+esc(pm.id)+'">Make default</button>':'<span class="hac-billing-default">Default</span>')+'</article>').join('');
   const invoices=(data.invoices||[]).map(inv=>'<article class="hac-billing-invoice"><span><b>Invoice '+esc(inv.number||inv.id)+'</b><small>'+esc(new Date(inv.created*1000).toLocaleDateString())+' · '+esc(inv.status||'')+'</small></span><strong>'+esc(new Intl.NumberFormat(undefined,{style:'currency',currency:(inv.currency||'usd').toUpperCase()}).format((inv.amount_paid||0)/100))+'</strong><span>'+(inv.invoice_pdf?'<button class="hac-app-secondary" data-billing-pdf="'+esc(inv.id)+'">Download PDF</button>':'')+'</span></article>').join('');
   mount.innerHTML='<div class="hac-billing-plan-row"><div><small>CURRENT PLAN</small><b>'+(sub?.billing_interval==='year'?'Annual':'Monthly')+' Premium</b><span>Next billing date · '+esc(dateLabel)+'</span></div><span class="hac-billing-state">'+esc(sub?.status||'No subscription')+'</span></div><div class="hac-billing-plan-actions"><button class="hac-app-secondary" data-billing-change="month">Switch to monthly · $1.99</button><button class="hac-app-secondary" data-billing-change="year">Switch to annual · $11.99</button>'+(sub?.cancel_at_period_end?'<button class="hac-app-primary" data-billing-action="resume">Resume subscription</button>':'<button class="hac-app-secondary" data-billing-action="cancel">Cancel at renewal</button>')+'</div><section class="hac-billing-inner"><h4>Payment methods</h4>'+(methods||'<p class="hac-settings-note">No saved card found.</p>')+'</section><section class="hac-billing-inner"><h4>Add a payment method</h4><button type="button" class="hac-app-primary" data-add-card>Add a new card securely</button><div data-card-entry hidden></div></section><section class="hac-billing-inner"><h4>Invoices & receipts</h4>'+(invoices||'<p class="hac-settings-note">No invoices are available yet.</p>')+'</section>';
  }catch(error){mount.innerHTML='<p class="hac-settings-note" role="alert">'+esc(error?.message||'Could not load billing details.')+'</p><button class="hac-app-secondary" data-billing-retry>Try again</button>';}
 }
 async function openAddCardForm(button) {
  const mount=panel.querySelector('[data-card-entry]');if(!mount)return;
  button.disabled=true;button.textContent='Preparing secure card form…';mount.hidden=false;mount.innerHTML='<p class="hac-settings-note">Connecting to Stripe…</p>';
  try{
   if(!window.Stripe){await new Promise((resolve,reject)=>{const existing=document.querySelector('script[data-stripe-js]');if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',reject,{once:true});return;}const script=document.createElement('script');script.src='https://js.stripe.com/v3/';script.async=true;script.dataset.stripeJs='true';script.onload=resolve;script.onerror=()=>reject(new Error('Stripe.js could not be loaded.'));document.head.append(script);});}
   if(typeof window.Stripe!=='function'||!config?.stripePublishableKey)throw new Error('Stripe card entry is not configured.');
   const intent=await billingRequest('setup_intent');const stripe=window.Stripe(config.stripePublishableKey);const elements=stripe.elements({clientSecret:intent.client_secret,appearance:{theme:'night',variables:{colorPrimary:'#78a8f2',colorBackground:'#172235',colorText:'#eef3ff',colorDanger:'#ff8b9a',borderRadius:'12px'}}});const payment=elements.create('payment');
   mount.innerHTML='<form data-card-form><div data-payment-element></div><p class="hac-settings-note" data-card-error role="alert"></p><button class="hac-app-primary" type="submit">Save payment method</button><button class="hac-app-secondary" type="button" data-card-cancel>Cancel</button></form>';
   payment.mount(mount.querySelector('[data-payment-element]'));
   mount.querySelector('[data-card-cancel]').addEventListener('click',()=>{payment.destroy();mount.hidden=true;button.disabled=false;button.textContent='Add a new card';});
   mount.querySelector('[data-card-form]').addEventListener('submit',async event=>{event.preventDefault();const submit=event.currentTarget.querySelector('[type=submit]'),error=mount.querySelector('[data-card-error]');submit.disabled=true;submit.textContent='Saving securely…';error.textContent='';try{const result=await stripe.confirmSetup({elements,confirmParams:{return_url:location.href},redirect:'if_required'});if(result.error)throw new Error(result.error.message||'Your payment method could not be saved.');payment.destroy();await loadBillingData();}catch(e){error.textContent=e?.message||'Could not save this card.';submit.disabled=false;submit.textContent='Save payment method';}});
   button.textContent='Card form ready';
  }catch(error){mount.innerHTML='<p class="hac-settings-note" role="alert">'+esc(error?.message||'Could not prepare card entry.')+'</p>';button.disabled=false;button.textContent='Try adding a card again';}
 }
 async function downloadBillingInvoice(invoiceId,button) {
  if(button)button.disabled=true;
  try{
   const result=await billingRequest('invoice_pdf',{invoice_id:invoiceId});
   const binary=atob(result.pdf_base64||''),bytes=new Uint8Array(binary.length);
   for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
   const link=document.createElement('a');link.href=url;link.download=result.filename||'HACplus-invoice.pdf';document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1500);
  }catch(error){const node=panel.querySelector('[data-premium-status]');if(node)node.textContent=error?.message||'Could not download invoice.';}
  finally{if(button)button.disabled=false;}
 }
 async function runBillingAction(action,button,extra={}) {
  if(button)button.disabled=true;
  try{await billingRequest(action,extra);await refreshPremiumStatus(1);await loadBillingData();}
  catch(error){const node=panel.querySelector('[data-premium-status]');if(node)node.textContent=error?.message||'Could not update billing.';if(button)button.disabled=false;}
 }
 async function startPremiumCheckout(button, action = 'checkout') {
  const interval = panel.querySelector('[data-premium-plan].is-selected')?.dataset.premiumPlan === 'monthly' ? 'month' : 'year';
  button.disabled = true;
  const previous = button.textContent;
  button.textContent = 'Opening secure checkout…';
  const statusNode = panel.querySelector('[data-premium-status]');
  const errorNode = panel.querySelector('[data-premium-promo-error]');
  if (errorNode) { errorNode.hidden = true; errorNode.textContent = ''; }
  try {
   const promoCode = panel.querySelector('[data-premium-promo]')?.value?.trim() || '';
   const offerSlug = new URLSearchParams(location.search).get('offer') || '';
   const checkoutExtra = offerSlug ? { interval, offer_slug: offerSlug } : (promoCode ? { interval, promo_code: promoCode } : { interval });
   const result = offerSlug ? await billingRequest('checkout', checkoutExtra) : await billingRequest(action, checkoutExtra);
   if(!result.client_secret)throw new Error('Stripe did not return an embedded checkout session.');
   if(!window.Stripe){await new Promise((resolve,reject)=>{const existing=document.querySelector('script[data-stripe-js]');if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',reject,{once:true});return;}const script=document.createElement('script');script.src='https://js.stripe.com/v3/';script.async=true;script.dataset.stripeJs='true';script.onload=resolve;script.onerror=()=>reject(new Error('Stripe.js could not be loaded.'));document.head.append(script);});}
   if(typeof window.Stripe!=='function'||!config?.stripePublishableKey)throw new Error('Stripe embedded checkout is not configured.');
   const checkout=await window.Stripe(config.stripePublishableKey).initEmbeddedCheckout({clientSecret:result.client_secret});
   const mount=panel.querySelector('[data-embedded-checkout]');if(!mount)throw new Error('Checkout area is unavailable.');
   mount.hidden=false;mount.innerHTML='';checkout.mount(mount);button.hidden=true;
   if(statusNode)statusNode.textContent='Secure checkout is ready. Complete payment below without leaving HAC+.';
  } catch (error) {
   const message = error?.message || 'Could not open Stripe Checkout.';
   if (errorNode) { errorNode.textContent = message; errorNode.hidden = false; errorNode.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
   if (statusNode) statusNode.textContent = message;
   button.disabled = false; button.textContent = previous;
  }
 }
 async function openPremiumPortal() {
  const billingLink=panel.querySelector('[data-settings-page="billing"]');
  if(billingLink){billingLink.click();return;}
  const settingsTab=panel.querySelector('[data-tab="settings"]');
  if(settingsTab)settingsTab.click();
 }
 const settingsPageStack=[];
 let activeTab=read('hacplus.active-tab.v1','home');
 const show=(tab,courseIndex=null)=>{
  activeTab=tab;write('hacplus.active-tab.v1',tab);
  if(tab!=='courses'||courseIndex==null){selectedCourseIndex=null;predictionMode=false;predictionCourseIndex=null;predictionOverrides=new Map();predictionAdds=[];}
  nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  nav.style.setProperty('--hac-tab-index',String(Math.max(0,['home','courses','calendar','settings'].indexOf(tab))));
  if(tab==='home'){
   const visible=newGraded;
   panel.innerHTML=heading('PONTE VEDRA HIGH SCHOOL','<span class="hac-welcome-shimmer">Welcome, '+esc(name==='there'?'Max':name)+'</span>')+'<section class="hac-app-section"><div class="hac-app-section-title"><h2>Recently graded</h2><span>NEW</span></div>'+(visible.length?'<div class="hac-recent-viewport"><div class="hac-recent-track">'+visible.map(a=>'<article class="hac-recent-card" data-seen-id="'+esc(stableId(a))+'"><div><b>'+esc(displayCourseName(a.name))+'</b><small>'+esc(displayCourseName(a.course))+'</small></div><strong'+gradeColorStyle(assignmentPercent(a))+'>'+esc(gradeScore(a))+'</strong></article>').join('')+'</div></div>':'<div class="hac-app-empty-state"><span class="hac-empty-icon" aria-hidden="true">✓</span><div><b>All caught up</b><small>New grades will show up here as soon as HAC posts them.</small></div></div>')+'</section>'+'<section class="hac-app-section hac-home-courses"><div class="hac-app-section-title"><h2>My Courses</h2><button data-open="courses">View all ›</button></div><div class="hac-home-course-list">'+courses.filter(c=>!hiddenCourses.has(c.name)).map(c=>{const i=courses.indexOf(c);return '<button type="button" class="hac-app-course hac-home-course-card" data-course="'+i+'"><span><b>'+esc(displayCourseName(c.name))+'</b><small>'+(c.assignments?.length||0)+' grades</small></span>'+gradePill(gradeOf(c))+'<i aria-hidden="true">›</i></button>';}).join('')+'</div></section><section class="hac-app-section"><div class="hac-app-section-title"><h2>Upcoming assignments</h2><button data-open="calendar">View all ›</button></div>'+(upcoming.length?upcoming.slice(0,5).map(assignmentCard).join(''):'<div class="hac-app-empty-state"><span class="hac-empty-icon" aria-hidden="true">↗</span><div><b>You’re all clear</b><small>There aren’t any upcoming ungraded assignments right now.</small></div></div>')+'</section>';
   const track=panel.querySelector('.hac-recent-track');if(track){if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{const ids=entries.filter(x=>x.isIntersecting&&x.intersectionRatio>=0.55).map(x=>x.target.dataset.seenId).filter(Boolean);if(ids.length){markSeen(ids.map(id=>({id})));ids.forEach(id=>{seen.add(id);});}}, {root:panel.querySelector('.hac-recent-viewport'),threshold:[0.55]});track.querySelectorAll('.hac-recent-card').forEach(card=>observer.observe(card));}track.addEventListener('touchstart',()=>{track.style.animationPlayState='paused';},{passive:true});track.addEventListener('touchend',()=>{track.style.animationPlayState='running';},{passive:true});}
  }
  if(tab==='courses'&&courseIndex==null){
   panel.innerHTML=heading('YOUR CLASSES','Courses','Choose a course to view its current grade and every assignment.')+'<section class="hac-gpa-summary hac-transcript-gpa"><div><small>UNWEIGHTED GPA</small><b>'+(snapshot?.transcript?.unweighted?.value||'—')+'</b><span>Class rank · '+(snapshot?.transcript?.unweighted?.rank||'—')+'</span></div><div><small>WEIGHTED GPA</small><b>'+(snapshot?.transcript?.weighted?.value||'—')+'</b><span>Class rank · '+(snapshot?.transcript?.weighted?.rank||'—')+'</span></div><p>Official transcript · completed semesters only. Current semester excluded.</p></section><div class="hac-app-course-list">'+courses.filter(c=>!hiddenCourses.has(c.name)).map(c=>{const i=courses.indexOf(c);return '<div class="hac-course-row" data-course-row="'+i+'"><div class="hac-course-delete-wrap"><button class="hac-course-delete" type="button" aria-label="Hold for 3 seconds to delete '+esc(displayCourseName(c.name))+'" title="Hold to delete"><span class="hac-delete-ring" aria-hidden="true"></span><small>Hold to delete</small></button></div><button class="hac-app-course" data-course="'+i+'"><span><b>'+esc(displayCourseName(c.name))+'</b><small>'+(c.assignments?.length||0)+' grades</small></span>'+gradePill(gradeOf(c))+'<i>›</i></button></div>';}).join('')+'</div>';
  }

  if(tab==='courses'&&courseIndex!=null){
   const c=courses[courseIndex];if(!c)return show('courses');selectedCourseIndex=courseIndex;
   const courseItems=all.filter(a=>a.course===c.name);
   if(predictionCourseIndex!==courseIndex){predictionCourseIndex=courseIndex;predictionMode=false;predictionOverrides=new Map();predictionAdds=[];}
   const simulationItems=courseItems.concat(predictionAdds.filter(a=>a.course===c.name));
   const gradeData=a=>{
    const saved=predictionOverrides.get(stableId(a));
    const weightRaw=val(a.weight),weight=weightRaw==null?1:Number(weightRaw);
    const multiplier=Number.isFinite(weight)?Math.max(0,weight):1;
    const pctRaw=val(a.percentage??a.percent);
    const pct=pctRaw==null||pctRaw===''?NaN:Number(pctRaw);
    const rawEarnedValue=val(a.score?.earned??a.score??a.earned),rawPossibleValue=val(a.score?.possible??a.totalPoints??a.possible);
    const rawEarned=rawEarnedValue==null||rawEarnedValue===''?NaN:Number(rawEarnedValue);
    const rawPossible=rawPossibleValue==null||rawPossibleValue===''?NaN:Number(rawPossibleValue);
    const weightedEarnedValue=val(a.weightedScore),weightedPossibleValue=val(a.weightedTotalPoints);
    const hacWeightedEarned=weightedEarnedValue==null||weightedEarnedValue===''?NaN:Number(weightedEarnedValue);
    const hacWeightedPossible=weightedPossibleValue==null||weightedPossibleValue===''?NaN:Number(weightedPossibleValue);
    // HAC Weight=0 means dropped/exempt: retain the visible assignment score,
    // but give it zero possible/earned points so it cannot affect averages.
    if(multiplier===0)return {earned:0,possible:0,pct:Number.isFinite(pct)?pct:Number.isFinite(rawEarned)&&rawPossible>0?100*rawEarned/rawPossible:null};
    const earned=saved?saved.earned*multiplier:
      Number.isFinite(hacWeightedEarned)?hacWeightedEarned:
      Number.isFinite(rawEarned)?rawEarned*multiplier:NaN;
    let possible=saved?saved.possible*multiplier:
      Number.isFinite(hacWeightedPossible)?hacWeightedPossible:
      Number.isFinite(rawPossible)?rawPossible*multiplier:NaN;
    let effectiveEarned=earned;
    if((!Number.isFinite(effectiveEarned)||!Number.isFinite(possible)||possible<=0)&&Number.isFinite(pct)){
      effectiveEarned=pct*multiplier;possible=100*multiplier;
    }
    const displayPct=Number.isFinite(pct)?pct:
      Number.isFinite(rawEarned)&&Number.isFinite(rawPossible)&&rawPossible>0?100*rawEarned/rawPossible:null;
    return {earned:effectiveEarned,possible,pct:displayPct??(possible>0?100*effectiveEarned/possible:null)};
   };
   // Quarter navigation must drive BOTH the assignment lists and every displayed average.
   const qitems=simulationItems.filter(a=>quarterOf(a)===selectedQuarter).sort((a,b)=>String(dateValue(b)).localeCompare(String(dateValue(a))));
   const totals={summative:{earned:0,possible:0},formative:{earned:0,possible:0}};
   qitems.forEach(a=>{const kind=classify(a),g=gradeData(a);if((kind==='summative'||kind==='formative')&&g.pct!=null){totals[kind].earned+=g.earned;totals[kind].possible+=g.possible;}});
   const categoryValue=kind=>{
    const official=selectedQuarter===currentQuarter()?val(c.categorySummary?.[kind]?.average):null;
    return official!=null&&Number.isFinite(Number(official))?Number(official):
      totals[kind].possible>0?100*totals[kind].earned/totals[kind].possible:null;
   };
   const categoryGrade=kind=>categoryValue(kind)==null?'—':formatGrade(categoryValue(kind));
   const summativeValue=categoryValue('summative'),formativeValue=categoryValue('formative');
   // If both categories have grades, apply HAC's 70/30 weighting. If only one
   // category has grades in this quarter, show that category's average rather
   // than incorrectly falling back to the all-year course average.
   const simulatedTotal=gradeOf(c); // HAC's displayed course average is the single source of truth in both list and detail.
   const summative=qitems.filter(a=>classify(a)==='summative'),formative=qitems.filter(a=>classify(a)==='formative'),other=qitems.filter(a=>classify(a)==='other');
   const detailAssignment=a=>{
    const g=gradeData(a),score=g.pct==null?'N/A':formatGrade(g.pct),key=stableId(a);
    const gradeMarkup=predictionMode?'<button type="button" class="hac-detail-score hac-predict-edit-grade" data-edit-grade="'+esc(key)+'" aria-label="Edit grade for '+esc(a.name||'assignment')+'"'+gradeColorStyle(g.pct)+'>'+esc(score)+(score==='N/A'?'':'%')+'</button>':'<strong class="hac-detail-score"'+gradeColorStyle(g.pct)+'>'+esc(score)+(score==='N/A'?'':'%')+'</strong>';
    return '<article class="hac-detail-assignment"><div class="hac-detail-assignment-copy"><b>'+esc(displayCourseName(a.name||'Untitled assignment'))+'</b><small>'+esc(dateValue(a)||'No date')+(predictionAdds.includes(a)?' · PREDICTED':'')+'</small></div>'+gradeMarkup+'</article>';
   };
   const updated=snapshot?.source_checked_at?new Date(snapshot.source_checked_at).toLocaleDateString():'Unavailable';
   panel.innerHTML='<button class="hac-app-back" data-back>‹ All courses</button><header class="hac-detail-hero"><span class="hac-detail-course-name">'+esc(displayCourseName(c.name))+'</span><small>Last updated: '+esc(updated)+'</small><strong>'+ (simulatedTotal==null?'—':formatGrade(simulatedTotal))+'</strong><button type="button" class="hac-detail-predict-button '+(predictionMode?'is-active':'')+'" data-predict>'+(predictionMode?'Done':'Predict ✎')+'</button>'+(predictionMode?'<small class="hac-predict-mode-hint">Prediction mode · Tap any grade to edit it</small>':'')+'</header><section class="hac-detail-category-grid"><article class="hac-detail-category-card"><div class="hac-detail-category-copy"><h2 class="hac-welcome-shimmer">Summative Assessment</h2><small>Weight: '+(Number.isFinite(Number(c.weights?.summative))?Number(c.weights.summative).toFixed(1):'—')+'</small></div><strong class="summative"'+gradeColorStyle(categoryValue('summative'))+'>'+esc(categoryGrade('summative'))+'</strong></article><article class="hac-detail-category-card"><div class="hac-detail-category-copy"><h2 class="hac-welcome-shimmer">Formative Assessment</h2><small>Weight: '+(Number.isFinite(Number(c.weights?.formative))?Number(c.weights.formative).toFixed(1):'—')+'</small></div><strong class="formative"'+gradeColorStyle(categoryValue('formative'))+'>'+esc(categoryGrade('formative'))+'</strong></article></section><div class="hac-quarter-control" aria-label="Quarter navigation"><button type="button" data-quarter="-1" aria-label="Previous quarter"><span aria-hidden="true">‹</span></button><strong>Quarter '+selectedQuarter+'</strong><button type="button" data-quarter="1" aria-label="Next quarter"><span aria-hidden="true">›</span></button></div><p class="hac-quarter-hint">Swipe left for the next quarter · swipe right for the previous quarter.</p><section class="hac-app-section hac-detail-assignment-section"><h2>Summative Assessments</h2>'+(summative.length?summative.map(detailAssignment).join(''):'<p class="hac-app-empty">No summative assessments this quarter.</p>')+'</section><section class="hac-app-section hac-detail-assignment-section"><h2>Formative Assessments</h2>'+(formative.length?formative.map(detailAssignment).join(''):'<p class="hac-app-empty">No formative assessments this quarter.</p>')+'</section>'+(other.length?'<section class="hac-app-section hac-detail-assignment-section"><h2>Other assignments</h2>'+other.map(detailAssignment).join('')+'</section>':'')+(predictionMode?'<button type="button" class="hac-predict-fab" data-add-predicted aria-label="Add predicted assignment">+</button>':'');
  }
  if(tab==='calendar'){
   const attendance=Array.isArray(snapshot?.attendance)?snapshot.attendance:[];
   const attendanceTypeLabel=type=>({absence:'Absence',tardy:'Tardy',early_dismissal:'Early dismissal',present:'Present'}[type]||'Attendance');
   const attendanceIcon=type=>({absence:'A',tardy:'T',early_dismissal:'E',present:'P'}[type]||'•');
   const attendanceMarkup=attendance.map(item=>'<article class="hac-attendance-row '+esc(item.type||'other')+'"><span class="hac-attendance-code" aria-hidden="true">'+attendanceIcon(item.type)+'</span><div><b>'+attendanceTypeLabel(item.type)+'</b><small>'+esc(item.description||item.code||'Attendance record')+(item.arrival_time?' · Arrived at '+esc(item.arrival_time):'')+(item.course?' · '+esc(item.course):'')+'</small></div><time>'+esc(new Date(item.date+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}))+'</time></article>').join('');
   const absences=attendance.filter(x=>x.type==='absence').length,tardies=attendance.filter(x=>x.type==='tardy').length,early=attendance.filter(x=>x.type==='early_dismissal').length;
   panel.innerHTML=heading('YOUR SCHOOL DAY','Calendar','Attendance history and upcoming work.')+'<section class="hac-app-section hac-attendance-section"><div class="hac-app-section-title"><h2>Attendance</h2><span>'+attendance.length+' RECORDS</span></div><div class="hac-attendance-summary"><div class="absence"><b>'+absences+'</b><small>Absences</small></div><div class="tardy"><b>'+tardies+'</b><small>Tardies</small></div><div class="early"><b>'+early+'</b><small>Early dismissals</small></div></div><div class="hac-attendance-legend"><span><i class="absence"></i> Absence</span><span><i class="tardy"></i> Tardy</span><span><i class="present"></i> Present</span></div>'+(attendance.length?attendanceMarkup:'<div class="hac-app-empty-state"><span class="hac-empty-icon" aria-hidden="true">✓</span><div><b>No attendance records found</b><small>HAC has not returned any attendance events yet.</small></div></div>')+'</section>'+serviceHoursMarkup()+'<section class="hac-app-section"><div class="hac-app-section-title"><h2>Upcoming assignments</h2></div>'+(upcoming.length?upcoming.sort((a,b)=>String(dateValue(a)).localeCompare(String(dateValue(b)))).map(assignmentCard).join(''):'<div class="hac-app-empty-state"><span class="hac-empty-icon" aria-hidden="true">↗</span><div><b>You’re all clear</b><small>No upcoming ungraded assignments right now.</small></div></div>')+'</section>';
  }
  if(tab==='settings'){
   const student=snapshot?.student||{},demo=snapshot?.demographics||{};
   const studentName=demo.name||snapshot?.student_name||student.name||snapshot?.studentName||'Student account';
   const rawStudentNumber=demo.studentId||student.student_number||student.studentNumber||snapshot?.student_number||snapshot?.student_id||'';
   const studentNumber=rawStudentNumber?(String(rawStudentNumber).startsWith('S')?rawStudentNumber:'S'+rawStudentNumber):'Student ID not returned by HAC';
   const code=read('hacplus.referral-code.v1','Loading…');
   const rows=[['invite',"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M19 8v6M22 11h-6\"/></svg>",'Invite Friends','Share your referral code'],['themes',"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 3a9 9 0 1 0 0 18h1.2a2 2 0 0 0 1.5-3.3 1.7 1.7 0 0 1 1.3-2.8H19a2 2 0 0 0 2-2A9 9 0 0 0 12 3Z\"/><circle cx=\"7.5\" cy=\"10\" r=\"1\"/><circle cx=\"11\" cy=\"6.8\" r=\"1\"/><circle cx=\"16\" cy=\"8\" r=\"1\"/></svg>",'Themes','Customize your app’s appearance'],['billing',"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M3 10h18M7 15h3\"/></svg>",'Billing & payments','Manage your plan, payment method, and invoices'],['notifications',"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9\"/><path d=\"M10 21h4\"/></svg>",'Notifications','Choose the updates you receive']];
   panel.innerHTML=heading('','Settings','')+
   '<button class="hac-settings-profile hac-settings-nav" data-settings-page="profile"><span class="hac-profile-avatar">'+esc(String(studentName).trim().split(/\\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase())+'</span><span class="hac-profile-copy"><strong>'+esc(studentName)+'</strong><small>'+esc(studentNumber)+'</small></span><span class="hac-settings-chevron">›</span></button>'+
   '<button class="hac-premium-banner hac-settings-nav" data-settings-page="premium"><span class="hac-premium-art">✦</span><span><strong>Premium</strong><small>Explore your premium benefits</small></span><span class="hac-settings-chevron">›</span></button>'+
   '<section class="hac-settings-list">'+rows.map(([id,icon,label,desc])=>'<button class="hac-settings-row" data-settings-page="'+id+'"><span class="hac-settings-icon">'+icon+'</span><span class="hac-settings-row-copy"><strong>'+label+'</strong><small>'+desc+'</small></span><span class="hac-settings-chevron">›</span></button>').join('')+
   '<div class="hac-settings-row"><span class="hac-settings-icon"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h3"/></svg></span><span class="hac-settings-row-copy"><strong>Face ID</strong><small>Require biometric unlock on this device</small></span><button class="hac-toggle '+(prefs.biometric?'is-on':'')+'" data-biometric aria-label="Toggle Face ID" aria-pressed="'+(prefs.biometric?'true':'false')+'"><i></i></button></div>'+
   '<div class="hac-settings-row"><span class="hac-settings-icon"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5M4 19h16"/><path d="m7 15 3-4 3 2 5-7"/></svg></span><span class="hac-settings-row-copy"><strong>Round Grades</strong><small>Show class averages as whole numbers</small></span><button class="hac-toggle '+(prefs.roundGrades!==false?'is-on':'')+'" data-round-grades aria-label="Toggle round grades" aria-pressed="'+(prefs.roundGrades!==false?'true':'false')+'"><i></i></button></div>'+
   '</section>'+
   '<button class="hac-settings-info-card hac-settings-nav" data-settings-page="account-info"><span class="hac-settings-icon"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg></span><span class="hac-settings-row-copy"><strong>Account Info</strong><small>View your student information from HAC.</small></span><span class="hac-settings-chevron">›</span></button>';
  }
  const hiddenList=panel.querySelector('#hac-hidden-course-list');if(hiddenList)hiddenList.innerHTML=hiddenCourses.size?[...hiddenCourses].map(n=>'<div class="hac-hidden-course"><span>'+esc(displayCourseName(n))+'</span><button data-restore-course="'+esc(n)+'">Restore</button></div>').join(''):'<p>No courses removed.</p>';
  const fontSelect=panel.querySelector('[data-font]');if(fontSelect)fontSelect.value=prefs.font||'system';
  if(syncMount){const slot=panel.querySelector('#hac-sync-slot');if(tab==='settings'&&slot)slot.append(syncMount);else panel.append(syncMount);}
 };
 nav.addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b)show(b.dataset.tab);});
 panel.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('hac-course-delete')){if(e.detail===0){const row=b.closest('.hac-course-row');const course=courses[Number(row?.dataset.courseRow)];if(course&&confirm('Delete '+displayCourseName(course.name)+' from your Courses list?')){hiddenCourses.add(course.name);saveHiddenCourses();show('courses');}}return;}
  if(b.dataset.tab)show(b.dataset.tab);
  if(b.dataset.settingsPage){
   settingsPageStack.push({html:panel.innerHTML,scrollTop:panel.scrollTop});
   const key=b.dataset.settingsPage,student=snapshot?.student||{},d=snapshot?.demographics||{},studentName=d.name||snapshot?.student_name||student.name||snapshot?.studentName||'Student account',studentId=d.studentId||student.student_number||student.studentNumber||snapshot?.student_number||snapshot?.student_id||'Not provided';
   const back='<button class="hac-settings-back" data-settings-back>‹ <span>Settings</span></button>';
   const row=(label,value)=>'<div class="hac-info-row"><span>'+label+'</span><strong>'+esc(value||'Not provided by HAC')+'</strong></div>';
   const formatStudentId=value=>value&&value!=='Not provided'?(String(value).startsWith('S')?String(value):'S'+value):'Not provided';
   const section=(title,body)=>'<section class="hac-settings-detail-card"><h3>'+title+'</h3>'+body+'</section>';
   const pages={
    profile:heading('ACCOUNT','Profile','Your connected school account')+section('Student account',row('Name',studentName)+row('Student ID',formatStudentId(studentId))+row('School',d.building||'St. Johns County School District'))+'<button class="hac-app-secondary" data-profile-signout>Sign out</button>',
    premium:heading('HAC+ PREMIUM','Your grades. Your edge.','Make every assignment count.')+'<div class="hac-premium-hero"><div class="hac-premium-orb"><span>✦</span></div><span class="hac-premium-pill">PREMIUM MEMBERSHIP</span><h2>Take control of your academic goals.</h2><p>Everything you need to understand your grades, plan ahead, and stay on track—all in one place.</p><div class="hac-premium-proof"><span>✦ More insight</span><span>◷ Less guesswork</span><span>↗ Better planning</span></div></div>'+'<div class="hac-premium-billing-status" data-premium-status role="status" aria-live="polite">Checking your subscription…</div>'+'<div class="hac-premium-content-grid">'+section('Everything included','<div class="hac-premium-feature-grid">'+[["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 3v18h18\"/><path d=\"m7 14 4-4 3 3 6-7\"/></svg>","Advanced grade analytics","Track grade trends and understand how every score affects your classes."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 19V5M4 19h16\"/><path d=\"m7 15 3-4 3 2 5-7\"/></svg>","GPA projections","See where your GPA is headed using your course performance."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>","What-if grade calculator","Try possible future scores and see how they could change your average."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M7 8h10M7 12h7\"/></svg>","Attendance insights","Review absences, tardies, and attendance patterns over time."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 3h14v18H5z\"/><path d=\"M8 8h8M8 12h8M8 16h5\"/></svg>","Transcript & GPA history","Explore completed semesters, course credits, cumulative GPA, and rank."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9\"/><path d=\"M10 21h4\"/></svg>","Grade notifications","Know when new grades and important school updates arrive."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 5h16v14H4z\"/><path d=\"M8 9h8M8 13h5\"/></svg>","Planning tools","Stay organized with upcoming work and academic goals."],["<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m12 2 2.8 6.2L21 11l-6.2 2.8L12 20l-2.8-6.2L3 11l6.2-2.8L12 2Z\"/></svg>","Exclusive themes","Personalize your HAC+ experience with premium appearance options."]].map(([ic,t,d])=>'<article><span class="hac-premium-feature-icon">'+ic+'</span><b>'+t+'</b><small>'+d+'</small></article>').join('')+'</div>')+section('Choose your plan','<div class="hac-premium-member-card" data-premium-member hidden><div class="hac-premium-member-top"><span class="hac-premium-member-badge" data-premium-member-state>Premium active</span><span class="hac-premium-member-mark" aria-hidden="true">✦</span></div><h4 data-premium-member-plan>Annual Premium plan</h4><p class="hac-premium-member-date" data-premium-member-date></p><p class="hac-premium-member-note" data-premium-member-note></p><div class="hac-premium-welcome" data-premium-welcome hidden>🎉 You’re in! Your HAC+ Premium membership is active.</div><button class="hac-app-primary hac-premium-cta" data-premium-portal>Manage subscription & payments →</button><small class="hac-premium-member-help">Manage your plan, payment methods, and invoices inside HAC+.</small></div><div class="hac-premium-enrollment" data-premium-enrollment><div class="hac-premium-plan-grid" role="group" aria-label="Choose a billing plan"><button type="button" class="hac-premium-plan" data-premium-plan="monthly" aria-pressed="false"><span>MONTHLY</span><strong>$1.99<small>/ month</small></strong><p>Flexible monthly access.</p></button><button type="button" class="hac-premium-plan is-recommended is-selected" data-premium-plan="yearly" aria-pressed="true"><span>YEARLY · BEST VALUE</span><strong>$11.99<small>/ year</small></strong><p>Save compared with monthly billing.</p></button></div><div class="hac-premium-checkout-card"><b>Paid subscription</b><span>Continue to secure checkout to start the selected plan today.</span><button class="hac-app-primary hac-premium-cta" data-premium-checkout>Continue to secure checkout →</button><div class="hac-embedded-checkout" data-embedded-checkout hidden></div></div><label class="hac-premium-promo"><span>Promo code (optional)</span><input type="text" data-premium-promo autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Enter code"></label><div class="hac-premium-trial" data-premium-trial-section hidden><b data-premium-trial-heading>14-day free trial</b><span data-premium-trial-copy>No charge today. Your selected plan starts billing after 14 days unless canceled first.</span><button class="hac-app-primary hac-premium-cta" data-premium-trial hidden>Start free trial →</button></div><p class="hac-premium-promo-error" data-premium-promo-error role="alert" hidden></p><p class="hac-premium-footnote">You can start a paid plan today or activate the free trial separately. A payment method is collected at checkout. If you choose the trial, your selected plan starts billing after 14 days unless canceled first.</p></div>').replace('<h3>Choose your plan</h3>','<h3 data-premium-section-heading>Choose your plan</h3>')+'</div>',
    billing:heading('ACCOUNT BILLING','Billing center','Your HAC+ Premium plan, payments, and invoices in one place.')+'<div class="hac-premium-billing-status" data-premium-status role="status" aria-live="polite">Checking your subscription…</div>'+section('Your subscription','<div class="hac-premium-member-card" data-premium-member hidden><div class="hac-premium-member-top"><span class="hac-premium-member-badge" data-premium-member-state>Premium active</span><span class="hac-premium-member-mark" aria-hidden="true">✦</span></div><h4 data-premium-member-plan>Premium plan</h4><p class="hac-premium-member-date" data-premium-member-date></p><p class="hac-premium-member-note" data-premium-member-note></p><small class="hac-premium-member-help">Manage your plan and billing details below, without leaving HAC+.</small></div><div data-billing-empty hidden><p class="hac-settings-note">There is no Premium subscription linked to this HAC+ account yet.</p><button class="hac-app-primary" data-settings-page="premium">Explore Premium plans →</button></div>')+section('Manage your payments','<div data-billing-controls hidden></div><p class="hac-settings-note">Payment details are securely processed by Stripe. HAC+ never stores your full card number.</p>'),
    invite:heading('COMMUNITY','Invite Friends','Share HAC+ and earn Premium together')+'<div class="hac-referral-hero"><span class="hac-referral-illustration">♧</span><h2>Invite Friends</h2><p>Share your referral code. Your friends get 30 days of Premium, and every 3 successful referrals earns you 90 days.</p></div>'+section('Your Referral Code','<div class="hac-referral-code"><strong data-referral-code>'+esc(read('hacplus.referral-code.v1','Loading…'))+'</strong><button class="hac-app-secondary hac-referral-copy" data-copy-referral aria-label="Copy referral code"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button></div><button class="hac-app-primary hac-referral-share" data-share-referral>Share Referral Link&nbsp; ↗</button><p class="hac-settings-note">A qualifying new HAC+ account receives 30 days of Premium. Every 3 qualifying referrals earns you 90 days.</p>')+section('Your rewards','<div class="hac-referral-rewards"><div><strong>30 days</strong><small>For each qualifying friend</small></div><div><strong>90 days</strong><small>For every 3 successful referrals</small></div></div><div class="hac-referral-progress"><strong data-referral-progress-title>Loading referral progress…</strong><div class="hac-referral-progress-track"><i data-referral-progress-fill style="width:0%"></i></div></div><p data-referral-status>Referral rewards are being loaded.</p>'),
    themes:heading('PERSONALIZE','Themes','Make HAC+ yours')+section('Appearance','<div class="hac-theme-grid">'+[['midnight','Midnight'],['aurora','Aurora'],['slate','Slate'],['ocean','Ocean'],['violet','Violet'],['rose','Rose'],['forest','Forest'],['light','Light'],['system','System']].map(([v,l])=>'<button data-theme="'+v+'" class="'+(prefs.theme===v?'is-selected':'')+'"><span class="theme-swatch theme-'+v+'"></span><strong>'+l+'</strong><small>'+(prefs.theme===v?'Selected':'Tap to preview')+'</small></button>').join('')+'</div><button type="button" class="hac-theme-reset" data-reset-theme>↺ Reset theme to default</button>')+section('Font style <em class="hac-premium-tag">PREMIUM</em>','<label class="hac-setting-row"><span>Font</span><select data-font><option value="system">System default</option><option value="inter">Inter</option><option value="manrope">Manrope</option><option value="dm-sans">DM Sans</option><option value="space-grotesk">Space Grotesk</option><option value="outfit">Outfit</option><option value="nunito">Nunito</option><option value="lora">Lora</option></select></label><label class="hac-setting-row"><span>Accent color</span><input type="color" data-accent value="'+esc(prefs.accent||prefs.colors.a)+'"></label>')+section('Grade colors <em class="hac-premium-tag">PREMIUM</em>',''+[['a','A'],['b','B'],['c','C'],['d','D'],['f','F']].map(([k,l])=>'<label class="hac-color-setting">'+l+'<input type="color" data-color="'+k+'" value="'+esc(prefs.colors[k])+'"></label>').join('')+'<button type="button" class="hac-theme-reset hac-grade-colors-reset" data-reset-grade-colors>↺ Reset grade colors to default</button>'),
    notifications:heading('STAY UPDATED','Notifications','Choose the updates you receive')+section('Push notifications','<p class="hac-settings-note">Allow notifications on this device. Background delivery requires the HAC+ push service to be configured.</p><div class="hac-setting-row"><span>Grade notifications</span><button class="hac-toggle '+(prefs.notifications?.grades?'is-on':'')+'" data-notification-toggle="grades" aria-label="Toggle grade notifications" aria-pressed="'+(prefs.notifications?.grades?'true':'false')+'"><i></i></button></div><div class="hac-setting-row"><span>Attendance updates</span><button class="hac-toggle '+(prefs.notifications?.attendance?'is-on':'')+'" data-notification-toggle="attendance" aria-label="Toggle attendance notifications" aria-pressed="'+(prefs.notifications?.attendance?'true':'false')+'"><i></i></button></div><div class="hac-setting-row"><span>Assignment reminders</span><button class="hac-toggle '+(prefs.notifications?.assignments?'is-on':'')+'" data-notification-toggle="assignments" aria-label="Toggle assignment reminders" aria-pressed="'+(prefs.notifications?.assignments?'true':'false')+'"><i></i></button></div><p class="hac-settings-note">'+(('Notification' in window&&Notification.permission==='granted')?'Browser permission granted on this device.':'Browser permission has not been granted.')+'</p>'),
    security:heading('SECURITY','Face ID','Add an extra layer of protection')+section('Biometric unlock','<p>HAC+ uses passkeys for biometric unlock. Face ID setup will be enabled once the secure account challenge and recovery flow are connected. The setting will remain off until enrollment can be verified.</p><div class="hac-premium-status">Secure setup not yet available</div>'),
    grades:heading('GRADE DISPLAY','Round Grades','Choose how grades appear')+section('Grade rounding','<div class="hac-setting-row"><span>Round to whole numbers</span><button class="hac-toggle '+(prefs.roundGrades!==false?'is-on':'')+'" data-round-grades><i></i></button></div><p>For example, 95.1% displays as 95%.</p>')
   };
   if(key==='account-info'){
    const groups=[['Student information',row('Name',d.name||studentName)+row('Student ID',formatStudentId(d.studentId||studentId))+row('Birth date',d.birthDate)+row('Grade',d.grade)+row('Gender',d.gender)+row('Language',d.language)],['School information',row('Building',d.building)+row('Academy','Academy')+row('Counselor',d.counselor)+row('Calendar',d.calendar)]];
    panel.innerHTML=back+heading('HAC PROFILE','Account Info','Student information from Home Access Center')+groups.map(([t,b])=>section(t,b)).join('')+(d.available?'<p class="hac-settings-note">Synced from your HAC student profile.</p>':'<p class="hac-settings-note">Demographic details will appear after the HAC demographic parser is connected.</p>');
   }else panel.innerHTML=back+(pages[key]||'');
   if (key === 'premium' || key === 'billing') refreshPremiumStatus(new URLSearchParams(location.search).get('checkout') === 'success' ? 12 : 1);
   if (key === 'billing') loadBillingData();
   if (key === 'invite') loadReferralData();
   return;
  }
  if(b.hasAttribute('data-settings-back')){const prior=settingsPageStack.pop();if(prior){panel.innerHTML=prior.html;panel.scrollTop=prior.scrollTop;}else show('settings');return;}
  if(b.dataset.premiumPlan){panel.querySelectorAll('[data-premium-plan]').forEach(plan=>{const selected=plan===b;plan.classList.toggle('is-selected',selected);plan.setAttribute('aria-pressed',selected?'true':'false');});return;}
  if(b.hasAttribute('data-premium-checkout')){startPremiumCheckout(b,'checkout');return;}
   if(b.hasAttribute('data-premium-trial')){startPremiumCheckout(b,'trial');return;}
  if(b.hasAttribute('data-premium-portal')){openPremiumPortal();return;}
  if(b.hasAttribute('data-add-card')){openAddCardForm(b);return;}
  if(b.dataset.billingAction){const action=b.dataset.billingAction;if(action==='cancel'&&!confirm('Cancel Premium at the end of the current billing period? You will keep access until then.'))return;runBillingAction(action,b);return;}
  if(b.dataset.billingChange){const interval=b.dataset.billingChange;if(!confirm('Switch your Premium plan to '+(interval==='year'?'annual ($11.99/year)':'monthly ($1.99/month)')+'? The change will apply without an immediate prorated charge.'))return;runBillingAction('change_plan',b,{interval});return;}
  if(b.dataset.billingDefault){runBillingAction('set_default_payment_method',b,{payment_method_id:b.dataset.billingDefault});return;}
  if(b.dataset.billingPdf){downloadBillingInvoice(b.dataset.billingPdf,b);return;}
  if(b.hasAttribute('data-billing-retry')){loadBillingData();return;}

  if(b.hasAttribute('data-service-goal')){const existing=panel.querySelector('[data-service-goal-dialog]');existing?.remove();const dialog=document.createElement('div');dialog.className='hac-service-goal-dialog';dialog.dataset.serviceGoalDialog='true';dialog.innerHTML='<div class="hac-service-goal-modal" role="dialog" aria-modal="true" aria-labelledby="hac-service-goal-title"><h3 id="hac-service-goal-title">Set your volunteer-hour goal</h3><p>Choose a scholarship milestone or enter a custom target.</p><div class="hac-service-goal-presets"><button type="button" data-goal-preset="75">75 · FMS</button><button type="button" data-goal-preset="100">100 · FAS</button><button type="button" data-goal-preset="150">150 · Competitive</button></div><label>Custom goal (hours)<input data-goal-input type="number" min="1" max="10000" step="0.25" value="'+serviceGoal+'"></label><div class="hac-service-goal-actions">'+(localStorage.getItem(SERVICE_GOAL_KEY)!==null?'<button type="button" data-goal-remove>Remove goal</button>':'')+'<button type="button" data-goal-cancel>Cancel</button><button type="button" data-goal-save>Save goal</button></div></div>';panel.append(dialog);return;}
  if(b.hasAttribute('data-goal-preset')){const input=panel.querySelector('[data-goal-input]');if(input)input.value=b.dataset.goalPreset;return;}
  if(b.hasAttribute('data-goal-cancel')){panel.querySelector('[data-service-goal-dialog]')?.remove();return;}
  if(b.hasAttribute('data-goal-remove')){localStorage.removeItem(SERVICE_GOAL_KEY);serviceGoal=100;panel.querySelector('[data-service-goal-dialog]')?.remove();show(activeTab);return;}
  if(b.hasAttribute('data-goal-save')){const input=panel.querySelector('[data-goal-input]'),next=Number(input?.value);if(!Number.isFinite(next)||next<1||next>10000){if(input)input.setCustomValidity('Enter a goal from 1 to 10,000 hours.');input?.reportValidity();return;}serviceGoal=next;write(SERVICE_GOAL_KEY,serviceGoal);panel.querySelector('[data-service-goal-dialog]')?.remove();show(activeTab);return;}
  if(b.dataset.open)show(b.dataset.open);
  if(b.dataset.course!=null){if(Date.now()<suppressCourseClickUntil)return;show('courses',Number(b.dataset.course));}
  if(b.hasAttribute('data-predict')){if(!isPremiumMember()){showPremiumUpsell('Grade prediction');return;}predictionMode=!predictionMode;show('courses',selectedCourseIndex);return;}
  if(b.hasAttribute('data-upsell-close')){panel.querySelector('[data-premium-upsell]')?.remove();return;}
  if(b.hasAttribute('data-upsell-premium')){panel.querySelector('[data-premium-upsell]')?.remove();show('settings');panel.querySelector('[data-settings-page="premium"]')?.click();return;}
  if(b.hasAttribute('data-add-predicted')){if(!isPremiumMember()){showPremiumUpsell('Grade prediction');return;}openPredictionEditor('new');return;}
  if(b.dataset.editGrade){if(!isPremiumMember()){showPremiumUpsell('Grade prediction');return;}openPredictionEditor('edit',b.dataset.editGrade);return;}
  if(b.dataset.restoreCourse){hiddenCourses.delete(b.dataset.restoreCourse);saveHiddenCourses();show('settings');}
  if(b.hasAttribute('data-back')){selectedCourseIndex=null;show('courses');}
  if(b.dataset.quarter){selectedQuarter=Math.max(1,Math.min(4,selectedQuarter+Number(b.dataset.quarter)));show('courses',selectedCourseIndex);}
  if(b.dataset.theme){prefs.theme=b.dataset.theme;write(PREF_KEY,prefs);applyTheme();panel.querySelectorAll('[data-theme]').forEach(x=>{const selected=x.dataset.theme===prefs.theme;x.classList.toggle('is-selected',selected);const small=x.querySelector('small');if(small)small.textContent=selected?'Selected':'Tap to preview';});} 
  if(b.hasAttribute('data-reset-theme')){prefs.theme='midnight';prefs.accent='#20c7b5';write(PREF_KEY,prefs);applyTheme();panel.querySelectorAll('[data-theme]').forEach(x=>{const selected=x.dataset.theme==='midnight';x.classList.toggle('is-selected',selected);const small=x.querySelector('small');if(small)small.textContent=selected?'Selected':'Tap to preview';});const accent=panel.querySelector('[data-accent]');if(accent)accent.value=prefs.accent;}
  if(b.hasAttribute('data-reset-grade-colors')){
   if(!isPremiumMember()){showPremiumUpsell('Custom grade colors');return;}
   prefs.colors={a:'#14b8a6',b:'#60a5fa',c:'#f59e0b',d:'#f97316',f:'#ef4444'};
   write(PREF_KEY,prefs);applyTheme();
   panel.querySelectorAll('[data-color]').forEach(input=>{input.value=prefs.colors[input.dataset.color];});
  }
  if(b.hasAttribute('data-reset-seen')){seen.clear();write(SEEN_KEY,[]);saveStudentPreferences().finally(()=>location.reload());}
  if(b.dataset.notificationToggle){
   const k=b.dataset.notificationToggle,current=!!prefs.notifications?.[k],next=!current;
   const save=enabled=>{prefs.notifications={...(prefs.notifications||{}),[k]:enabled};write(PREF_KEY,prefs);b.classList.toggle('is-on',enabled);b.setAttribute('aria-pressed',String(enabled));};
   if(next&&'Notification' in window&&Notification.permission!=='granted'){
    Notification.requestPermission().then(permission=>save(permission==='granted')).catch(()=>save(false));
   }else save(next);
  }
  if(b.hasAttribute('data-round-grades')){prefs.roundGrades=!(prefs.roundGrades!==false);write(PREF_KEY,prefs);b.classList.toggle('is-on',prefs.roundGrades!==false);b.setAttribute('aria-pressed',String(prefs.roundGrades!==false));}
  if(b.hasAttribute('data-biometric')){const supported=!!(window.PublicKeyCredential&&navigator.credentials&&navigator.credentials.create);if(!supported){alert('This browser does not support biometric unlock. Try Safari on an iPhone with Face ID enabled.');return;}if(!prefs.biometric){if(!window.isSecureContext){alert('Biometric unlock requires a secure HTTPS connection.');return;}PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(available=>{if(!available){alert('No Face ID or platform biometric authenticator is available on this device.');return;}alert('Face ID setup needs a server-verified passkey challenge before it can protect your account. The switch will stay off until that secure setup is connected.');}).catch(()=>alert('Could not check biometric availability.'));}else{prefs.biometric=false;write(PREF_KEY,prefs);show('settings');}}
  if(b.hasAttribute('data-copy-referral')){const code=read('hacplus.referral-code.v1','');navigator.clipboard?.writeText(code).then(()=>{b.classList.add('is-copied');b.setAttribute('aria-label','Referral code copied');window.setTimeout(()=>{b.classList.remove('is-copied');b.setAttribute('aria-label','Copy referral code');},1600);}).catch(()=>alert('Copy your referral code manually.'));}
  if(b.hasAttribute('data-share-referral')){const code=read('hacplus.referral-code.v1',''),url=location.origin+location.pathname+'?ref='+encodeURIComponent(code),shareData={title:'Join me on HAC+',text:'Try HAC+ to keep track of your grades and assignments.',url};if(navigator.share)navigator.share(shareData).catch(()=>{});else navigator.clipboard?.writeText(url).then(()=>{b.textContent='Link copied';}).catch(()=>alert(url));}
  if(b.hasAttribute('data-premium')){const x=panel.querySelector('#hac-premium-status');if(x)x.textContent='Stripe checkout is not active until server billing credentials and webhooks are configured.';}
  if(b.hasAttribute('data-profile-signout'))document.querySelector('#signout')?.click();
  if(b.hasAttribute('data-add-manual'))openManualEditor();
 });

 let quarterTouch=null;
 let courseSwipe=null;
 let suppressCourseClickUntil=0;
 let deleteHold=null;
 const cancelDeleteHold=()=>{if(!deleteHold)return;clearInterval(deleteHold.interval);clearTimeout(deleteHold.timeout);deleteHold.button.style.setProperty('--hold-progress','0');deleteHold.button.classList.remove('is-holding');deleteHold=null;};
 const beginDeleteHold=button=>{
  cancelDeleteHold();
  const row=button.closest('.hac-course-row');
  if(!row)return;
  const course=courses[Number(row.dataset.courseRow)];
  if(!course)return;
  const started=performance.now();
  button.classList.add('is-holding');
  const update=()=>{if(!deleteHold)return;const progress=Math.min(1,(performance.now()-started)/3000);button.style.setProperty('--hold-progress',String(progress));if(progress>=1){clearInterval(deleteHold.interval);clearTimeout(deleteHold.timeout);deleteHold=null;hiddenCourses.add(course.name);saveHiddenCourses();show('courses');}};
  deleteHold={button,interval:setInterval(update,25),timeout:setTimeout(update,3020)};
  update();
 };
 panel.addEventListener('pointerdown',e=>{
  const deleteButton=e.target.closest('.hac-course-delete');
  if(deleteButton){e.preventDefault();try{deleteButton.setPointerCapture(e.pointerId);}catch{}beginDeleteHold(deleteButton);return;}
  const courseButton=e.target.closest('.hac-app-course');
  if(courseButton){const row=courseButton.closest('.hac-course-row');if(row){try{courseButton.setPointerCapture(e.pointerId);}catch{}courseSwipe={row,startX:e.clientX,startY:e.clientY,pointerId:e.pointerId,moved:false};}}
 });
 panel.addEventListener('pointermove',e=>{
  if(!courseSwipe||courseSwipe.pointerId!==e.pointerId)return;
  const dx=e.clientX-courseSwipe.startX,dy=e.clientY-courseSwipe.startY;
  if(Math.abs(dx)>14&&Math.abs(dx)>Math.abs(dy)*1.2){
   if(dx>38){courseSwipe.row.classList.add('is-revealed');courseSwipe.row.dataset.revealed='true';courseSwipe.moved=true;suppressCourseClickUntil=Date.now()+550;e.preventDefault();}
   else if(dx< -30){courseSwipe.row.classList.remove('is-revealed');delete courseSwipe.row.dataset.revealed;courseSwipe.moved=true;suppressCourseClickUntil=Date.now()+550;e.preventDefault();}
  }
 });
 const endCourseSwipe=e=>{if(courseSwipe&&courseSwipe.pointerId===e.pointerId){if(courseSwipe.moved)suppressCourseClickUntil=Date.now()+550;courseSwipe=null;}cancelDeleteHold();};
 panel.addEventListener('pointerup',endCourseSwipe);
 panel.addEventListener('pointercancel',endCourseSwipe);
 panel.addEventListener('touchstart',e=>{
  if(selectedCourseIndex==null||e.touches.length!==1)return;
  if(e.target.closest('button,input,select,textarea,a,.hac-settings-group'))return;
  quarterTouch={x:e.touches[0].clientX,y:e.touches[0].clientY};
 },{passive:true});
 panel.addEventListener('touchend',e=>{
  if(selectedCourseIndex==null||!quarterTouch)return;
  const dx=e.changedTouches[0].clientX-quarterTouch.x,dy=e.changedTouches[0].clientY-quarterTouch.y;quarterTouch=null;
  if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.25){selectedQuarter=Math.max(1,Math.min(4,selectedQuarter+(dx<0?1:-1)));show('courses',selectedCourseIndex);}
 },{passive:true});
 panel.addEventListener('touchcancel',()=>{quarterTouch=null;},{passive:true});
 const saveAppearanceValue=(target)=>{
  if(!target)return;
  const isPremiumSetting=!!((target.dataset.font&&target.value!=='system')||target.dataset.color||target.dataset.accent);
  if(isPremiumSetting&&!isPremiumMember()){
   if(target.dataset.font)target.value=prefs.font||'system';
   if(target.dataset.color)target.value=prefs.colors[target.dataset.color]||'#888888';
   if(target.dataset.accent)target.value=prefs.accent||'#20c7b5';
   showPremiumUpsell(target.dataset.font?'Premium fonts':target.dataset.color?'Custom grade colors':'Accent colors');return;
  }
  if(target.dataset.color){prefs.colors[target.dataset.color]=target.value;write(PREF_KEY,prefs);applyTheme();}
  if(target.dataset.font){prefs.font=target.value;write(PREF_KEY,prefs);applyTheme();}
  if(target.dataset.accent){prefs.accent=target.value;prefs.colors.a=target.value;write(PREF_KEY,prefs);applyTheme();}
 };
 panel.addEventListener('input',e=>{if(e.target.matches('[data-accent],[data-font],[data-color]'))saveAppearanceValue(e.target);});
 panel.addEventListener('change',e=>{if(e.target.matches('[data-accent],[data-font],[data-color]'))saveAppearanceValue(e.target);});
 function openPredictionEditor(mode,key){
  const course=courses[selectedCourseIndex];if(!course)return;
  const original=mode==='edit'?all.find(a=>stableId(a)===key)||predictionAdds.find(a=>stableId(a)===key):null;
  if(mode==='edit'&&!original)return;
  const saved=original?predictionOverrides.get(stableId(original)):null;
  const rawEarned=saved?.earned??val(original?.score?.earned??original?.earned);
  const rawPossible=saved?.possible??val(original?.score?.possible??original?.possible);
  const rawPct=val(original?.percentage??original?.percent);
  const earned=rawEarned??(rawPct!=null?rawPct:90),possible=rawPossible??(rawPct!=null?100:100);
  const wrap=document.createElement('div');wrap.className='hac-manual-modal hac-predict-modal';
  wrap.innerHTML='<form><button type="button" class="close" aria-label="Close">×</button><h2>'+(mode==='edit'?'Change predicted grade':'Add predicted assignment')+'</h2>'+(mode==='new'?'<label>Assignment name<input name="name" required maxlength="100" value="New assignment"></label><label>Assessment type<select name="kind"><option value="summative">Summative Assessment</option><option value="formative">Formative Assessment</option></select></label>':'<p class="hac-predict-edit-name">'+esc(original.name||'Assignment')+'</p>')+'<label>Points earned<input name="earned" type="number" min="0" step="any" required value="'+esc(earned)+'"></label><label>Points possible<input name="possible" type="number" min="0.01" step="any" required value="'+esc(possible)+'"></label><p class="hac-predict-method">This is a temporary what-if change. Your official HAC grades will not be modified.</p><button class="hac-app-primary">'+(mode==='edit'?'Apply grade':'Add predicted assignment')+'</button></form>';
  document.body.append(wrap);wrap.querySelector('.close').onclick=()=>wrap.remove();
  wrap.querySelector('form').onsubmit=e=>{
   e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),eVal=Number(d.earned),pVal=Number(d.possible);
   if(!Number.isFinite(eVal)||!Number.isFinite(pVal)||pVal<=0||eVal<0||eVal>pVal){alert('Points earned must be between zero and points possible.');return;}
   if(mode==='edit')predictionOverrides.set(stableId(original),{earned:eVal,possible:pVal});
   else predictionAdds.push({id:'prediction-'+crypto.randomUUID(),course:course.name,name:d.name,category:d.kind==='summative'?'Summative Assessment':'Formative Assessment',earned:eVal,possible:pVal,dateDueText:new Date().toISOString().slice(0,10),dateDueISO:new Date().toISOString().slice(0,10)});
   wrap.remove();show('courses',selectedCourseIndex);
  };
 }

 const resetPremiumAppearance=()=>{
  prefs.font='system';
  prefs.accent='#20c7b5';
  prefs.colors={a:'#14b8a6',b:'#60a5fa',c:'#f59e0b',d:'#f97316',f:'#ef4444'};
  write(PREF_KEY,prefs);
  const font=panel.querySelector('[data-font]');if(font)font.value='system';
  const accent=panel.querySelector('[data-accent]');if(accent)accent.value=prefs.accent;
  panel.querySelectorAll('[data-color]').forEach(input=>{input.value=prefs.colors[input.dataset.color];});
  applyTheme();
 };
 function applyTheme(){
  const theme=['midnight','aurora','slate','light','system','ocean','violet','rose','forest'].includes(prefs.theme)?prefs.theme:'midnight';
  const resolved=theme==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'midnight'):theme;
  document.documentElement.dataset.hacTheme=resolved;
  document.documentElement.style.colorScheme=resolved==='light'?'light':'dark';
  document.documentElement.style.setProperty('--hac-app-a',prefs.accent||prefs.colors.a);
  document.documentElement.dataset.hacFont=['system','inter','manrope','dm-sans','space-grotesk','outfit','nunito','lora'].includes(prefs.font)?prefs.font:'system';
 }
 function openManualEditor(){
  const wrap=document.createElement('div');wrap.className='hac-manual-modal';wrap.innerHTML='<form><button type="button" class="close">×</button><h2>Add manual assignment</h2><label>Assignment<input name="name" required maxlength="120"></label><label>Course<select name="course">'+courses.map(c=>'<option>'+esc(c.name)+'</option>').join('')+'</select></label><label>Category<input name="category" placeholder="Homework, quiz, test"></label><label>Due date<input name="dateDue" type="date"></label><label>Points earned<input name="earned" type="number" step="any"></label><label>Points possible<input name="possible" type="number" step="any"></label><button class="hac-app-primary">Save manual assignment</button></form>';
  document.body.append(wrap);wrap.querySelector('.close').onclick=()=>wrap.remove();wrap.querySelector('form').onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));manual.push({...d,id:'manual-'+crypto.randomUUID(),earned:d.earned===''?null:Number(d.earned),possible:d.possible===''?null:Number(d.possible)});write(MANUAL_KEY,manual);wrap.remove();show('settings');};
 }
 applyTheme();
 const referralFromUrl=new URLSearchParams(location.search).get('ref');
 if(referralFromUrl&&/^HAC[A-Z0-9]{6,10}$/i.test(referralFromUrl)){write('hacplus.pending-referral.v1',referralFromUrl.toUpperCase());}
 if(read('hacplus.pending-referral.v1',''))loadReferralData();
 const returnParams = new URLSearchParams(location.search);
 const checkoutReturn = returnParams.get('checkout')==='success';
 const checkoutSession = returnParams.get('session_id') || '';
 let checkoutAlreadyPresented = false;
 if(checkoutReturn && checkoutSession){try{checkoutAlreadyPresented=sessionStorage.getItem('hacplus.premium-celebrated.'+checkoutSession)==='1';}catch{}}
 const billingReturn = (returnParams.has('billing') || checkoutReturn) && !checkoutAlreadyPresented;
 if (billingReturn) {
  show('settings');
  panel.querySelector('[data-settings-page="premium"]')?.click();
 } else {
  show(['home','courses','calendar','settings'].includes(activeTab)?activeTab:'home');
 }
 billingRequest('status').then(result=>{premiumEntitled=result?.premium===true;if(!premiumEntitled)resetPremiumAppearance();else applyTheme();}).catch(()=>{premiumEntitled=false;applyTheme();});
 loadStudentPreferences().then(()=>{refreshNewGraded();show(activeTab);});
}
