import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.js';
const base=import.meta.env.BASE_URL;
const root=document.querySelector('#admin');
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const supabase=config.supabaseUrl&&config.supabaseAnonKey?createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
let user=null,adminRole='analyst',subscriptions=[];
function login(message='Sign in with an authorized administrator account.'){
root.innerHTML=`<main class="wrap"><header class="top"><a class="brand" href="${base}">HAC<span>+</span> <small class="muted">/ ADMIN</small></a><a class="btn" href="${base}app/">Public site ↗</a></header><section class="card login"><div class="muted" style="font-size:10px;letter-spacing:.18em;font-weight:800">RESTRICTED ACCESS</div><h1>Admin sign in.</h1><p>Only accounts on the HAC+ administrator allowlist can open this dashboard.</p><button class="btn full" id="google">Continue with Google</button><div class="field"><label for="email">EMAIL ADDRESS</label><input id="email" type="email" autocomplete="email" placeholder="you@example.com"></div><button class="btn primary full" id="magic">Send secure sign-in link</button><div class="status" id="status" role="status">${safe(message)}</div><p>Signing in does not grant admin access. Your email must be explicitly authorized by an existing administrator.</p></section></main>`;
root.querySelector('#google')?.addEventListener('click',async()=>{if(!supabase)return status('Supabase is not configured.');const {error}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.href}});if(error)status(error.message)});
root.querySelector('#magic')?.addEventListener('click',async()=>{if(!supabase)return status('Supabase is not configured.');const email=root.querySelector('#email').value.trim().toLowerCase();if(!email)return status('Enter your email address.');const {error}=await supabase.auth.signInWithOtp({email,options:{emailRedirectTo:location.href}});status(error?error.message:'Check your inbox for your secure sign-in link.')});
}
function status(message){const el=root.querySelector('#status');if(el)el.textContent=message;}
async function requireAdmin(){
 if(!supabase){login('Admin authentication is not configured.');return false;}
 const {data,error}=await supabase.auth.getSession();user=data?.session?.user||null;
 if(!user){login();return false;}
 const {data:admin,error:adminError}=await supabase.from('hacplus_admins').select('email,role,enabled').eq('email',(user.email||'').toLowerCase()).eq('enabled',true).maybeSingle();
 if(adminError||!admin){await supabase.auth.signOut();login('This email is not authorized for HAC+ administration.');return false;}
 await renderDashboard(admin);return true;
}
async function renderDashboard(admin){
 adminRole=admin.role||'analyst';
 root.innerHTML=`<main class="wrap"><header class="top"><a class="brand" href="${base}">HAC<span>+</span> <small class="muted">/ ADMIN</small></a><div class="row"><span class="muted">${safe(user.email)} · ${safe(admin.role)}</span><button class="btn" id="signout">Sign out</button></div></header><div class="notice">Administrator access is restricted. Student identifiers are pseudonymous; IP addresses are retained for security and abuse review. Do not export or share them unnecessarily.</div><section class="card directory-switch-card" aria-labelledby="directory-switch-title"><div><p class="switch-eyebrow">PUBLIC SITE ROUTING</p><h2 id="directory-switch-title">Homepage directory</h2><p class="muted">Choose which experience appears at the main domain and which appears under <code>/app/</code>.</p></div><div class="directory-switch-row"><span class="switch-state-label" id="directory-left-label">Current setup</span><label class="directory-toggle"><input id="directory-swap-toggle" type="checkbox" aria-label="Swap homepage and app directories"><span class="directory-toggle-track"></span></label><span class="switch-state-label" id="directory-right-label">Swap directories</span></div><p class="status" id="directory-switch-status" role="status" aria-live="polite">Loading current routing…</p><small class="muted">Off: sign-in at / and public site at /app/. On: public site at / and sign-in at /app/.</small></section><section class="grid"><article class="card stat"><small>REGISTERED STUDENT ACCOUNTS</small><strong id="users">—</strong></article><article class="card stat"><small>ACTIVE ACCOUNTS · 7 DAYS</small><strong id="active">—</strong></article><article class="card stat"><small>VISITS · 24 HOURS</small><strong id="visits">—</strong></article><article class="card stat"><small>REFRESH FAILURES · 24 HOURS</small><strong id="failures">—</strong></article></section><section class="layout"><article class="card"><h2 class="section-title">Student accounts</h2><div class="table-wrap"><table><thead><tr><th>First name</th><th>Student ref</th><th>Created</th><th>Last seen</th><th>Status</th></tr></thead><tbody id="students"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div></article><article class="card"><h2 class="section-title">Administrator access</h2><div class="field"><label for="new-admin">ADD ADMIN EMAIL</label><input id="new-admin" type="email" placeholder="name@example.com"></div><button class="btn primary" id="add-admin">Authorize email</button><p class="status" id="admin-status"></p><div class="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th></th></tr></thead><tbody id="admins"></tbody></table></div></article></section><section class="card" style="margin-top:14px" id="subscription-module"><div class="toolbar"><div><h2>Billing control center</h2><p class="muted subcopy">Subscription health, recurring run rate, trials, and customer billing actions.</p></div><div class="actions"><input id="subscription-search" aria-label="Search subscriptions" placeholder="Search student ref or status"><button class="btn small" id="reload-subscriptions">Refresh subscriptions</button></div></div><div class="billing-kpis" id="billing-kpis" aria-live="polite"></div><div id="subscription-summary" class="subscription-summary"></div><div class="table-wrap"><table><thead><tr><th>Student ref</th><th>Plan</th><th>Status</th><th>Trial ends</th><th>Access / renewal ends</th><th>Cancellation</th><th>Actions</th></tr></thead><tbody id="subscriptions"><tr><td colspan="7" class="empty">Loading subscriptions…</td></tr></tbody></table></div><p class="status" id="subscription-status" role="status"></p></section><section class="card campaign-module" style="margin-top:14px"><div class="toolbar"><div><h2>Personalized Premium links</h2><p class="muted subcopy">Create a branded offer page with an automatic Premium discount or extended free trial.</p></div><button class="btn small" id="reload-offers">Refresh links</button></div><form id="campaign-form" class="campaign-form"><div class="campaign-fields"><div class="field"><label for="campaign-name">PERSON / CAMPAIGN NAME</label><input id="campaign-name" maxlength="80" required placeholder="e.g. Jordan's welcome offer"></div><div class="field"><label for="campaign-headline">LANDING PAGE HEADLINE</label><input id="campaign-headline" maxlength="100" required placeholder="Your Premium access starts here"></div><div class="field"><label for="campaign-description">PERSONAL MESSAGE</label><input id="campaign-description" maxlength="500" placeholder="A short personal message (optional)"></div><div class="field"><label for="campaign-type">OFFER TYPE</label><select id="campaign-type"><option value="discount">Automatic discount</option><option value="trial">Free trial</option></select></div><div class="field" id="campaign-discount-field"><label for="campaign-discount">DISCOUNT (%)</label><input id="campaign-discount" type="number" min="1" max="100" value="25"></div><div class="field" id="campaign-trial-field" hidden><label for="campaign-trial">TRIAL LENGTH (DAYS)</label><input id="campaign-trial" type="number" min="1" max="90" value="30"></div><div class="field"><label for="campaign-limit">MAX REDEMPTIONS</label><input id="campaign-limit" type="number" min="1" max="10000" value="1"><small class="muted">Set to 1 for a personal, single-use link.</small></div><div class="field"><label for="campaign-expiry">EXPIRES (OPTIONAL)</label><input id="campaign-expiry" type="date"></div></div><button class="btn primary" id="create-campaign" type="submit">Create personalized link ↗</button><p class="status" id="campaign-status" role="status"></p></form><div class="table-wrap"><table><thead><tr><th>Name</th><th>Offer</th><th>Usage</th><th>Expires</th><th>Link</th><th>Status</th></tr></thead><tbody id="campaign-links"><tr><td colspan="6" class="empty">Loading personalized links…</td></tr></tbody></table></div></section><section class="card" style="margin-top:14px"><div class="toolbar"><h2>Recent activity & IP addresses</h2><button class="btn small" id="reload">Refresh data</button></div><div class="table-wrap"><table><thead><tr><th>Time</th><th>Event</th><th>Student / actor</th><th>IP address</th><th>Page / details</th></tr></thead><tbody id="events"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div></section><p class="footer">HAC+ private administration · All data access is enforced by Supabase Row Level Security.</p></main>`;
 if(!['owner','admin'].includes(adminRole))root.querySelector('.campaign-module')?.remove();
 root.querySelector('#signout').onclick=async()=>{await supabase.auth.signOut();login('Signed out.')};
 const directoryToggle=root.querySelector('#directory-swap-toggle');
 if(directoryToggle){
  directoryToggle.disabled=!['owner','admin'].includes(adminRole);
  directoryToggle.addEventListener('change',saveDirectorySetting);
  loadDirectorySetting();
 }

 root.querySelector('#reload').onclick=loadData;
 root.querySelector('#add-admin').onclick=addAdmin;
 root.querySelector('#reload-subscriptions').onclick=loadSubscriptions;
 root.querySelector('#reload-offers').onclick=loadOffers;
 root.querySelector('#campaign-type').onchange=updateCampaignFields;
 root.querySelector('#campaign-form').onsubmit=createCampaign;
 updateCampaignFields();

 root.querySelector('#subscription-search').oninput=renderSubscriptions;
 await loadData();
 await loadSubscriptions();
 await loadOffers();
}
async function loadDirectorySetting(){
 const toggle=root.querySelector('#directory-swap-toggle'),label=root.querySelector('#directory-switch-status');
 if(!toggle||!label)return;
 const {data,error}=await supabase.from('hacplus_site_settings').select('swap_home_app').eq('id',1).single();
 if(error){label.textContent='Could not load routing setting: '+error.message;toggle.disabled=true;return;}
 toggle.checked=data.swap_home_app===true;updateDirectoryLabels(toggle.checked);
 label.textContent=toggle.checked?'Swapped: public homepage is at / and sign-in is at /app/.':'Current: sign-in is at / and public homepage is at /app/.';
}
function updateDirectoryLabels(swapped){
 const left=root.querySelector('#directory-left-label'),right=root.querySelector('#directory-right-label');
 if(left)left.classList.toggle('active',!swapped);
 if(right)right.classList.toggle('active',swapped);
}
async function saveDirectorySetting(){
 const toggle=root.querySelector('#directory-swap-toggle'),label=root.querySelector('#directory-switch-status');
 if(!toggle||!label)return;
 const next=toggle.checked;toggle.disabled=true;label.textContent='Saving directory configuration…';
 const {data,error}=await supabase.from('hacplus_site_settings').update({swap_home_app:next,updated_at:new Date().toISOString(),updated_by:user.email}).eq('id',1).select('swap_home_app').single();
 toggle.disabled=!['owner','admin'].includes(adminRole);
 if(error){toggle.checked=!next;updateDirectoryLabels(!next);label.textContent='Could not save: '+error.message;return;}
 toggle.checked=data.swap_home_app===true;updateDirectoryLabels(toggle.checked);
 label.textContent=toggle.checked?'Saved. Public homepage is now at /; sign-in is at /app/.':'Saved. Sign-in is at /; public homepage is at /app/.';
}
async function loadSubscriptions(){
 const target=root.querySelector('#subscriptions'); if(!target)return;
 target.innerHTML='<tr><td colspan="7" class="empty">Loading subscriptions…</td></tr>';
 const {data,error}=await supabase.functions.invoke('hacplus-admin-billing',{body:{action:'list'}});
 if(error||!data?.ok){target.innerHTML='<tr><td colspan="7" class="empty">Subscription data could not be loaded.</td></tr>';subStatus(data?.error||error?.message||'Try again shortly.');return;}
 subscriptions=Array.isArray(data.subscriptions)?data.subscriptions:[];
 renderSubscriptions();
}
function subStatus(message){const el=root.querySelector('#subscription-status');if(el)el.textContent=message||'';}
function formatDate(value){if(!value)return'—';const d=new Date(value);return Number.isNaN(d.valueOf())?'—':d.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
function renderSubscriptions(){
 const body=root.querySelector('#subscriptions');if(!body)return;
 const q=(root.querySelector('#subscription-search')?.value||'').trim().toLowerCase();
 const rows=subscriptions.filter(s=>!q||[s.student_ref,s.status,s.billing_interval].some(v=>String(v||'').toLowerCase().includes(q)));
 const active=subscriptions.filter(s=>['active','trialing'].includes(s.status)).length;
 const ending=subscriptions.filter(s=>s.cancel_at_period_end).length;
 const trialing=subscriptions.filter(s=>s.status==='trialing').length;
 const paying=subscriptions.filter(s=>s.status==='active').length;
 const pastDue=subscriptions.filter(s=>s.status==='past_due').length;
 const monthly=subscriptions.filter(s=>s.status==='active'&&s.billing_interval==='month').length;
 const annual=subscriptions.filter(s=>s.status==='active'&&s.billing_interval==='year').length;
 const estimatedMrr=monthly*1.99+annual*(11.99/12);
 const money=new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'}).format(estimatedMrr);
 const kpis=root.querySelector('#billing-kpis');
 if(kpis)kpis.innerHTML='<article class="billing-kpi billing-kpi-featured"><span>ESTIMATED GROSS MRR</span><strong>'+money+'</strong><small>Based on current active list prices</small></article><article class="billing-kpi"><span>ACTIVE PAID</span><strong>'+paying+'</strong><small>'+monthly+' monthly · '+annual+' annual</small></article><article class="billing-kpi"><span>IN FREE TRIAL</span><strong>'+trialing+'</strong><small>Premium access enabled</small></article><article class="billing-kpi"><span>PAST DUE</span><strong>'+pastDue+'</strong><small>Payment follow-up may be needed</small></article>';
 root.querySelector('#subscription-summary').innerHTML=`<span><strong>${active}</strong> with Premium access</span><span><strong>${trialing}</strong> in trial</span><span><strong>${ending}</strong> scheduled to end</span><span><strong>${subscriptions.length}</strong> records</span>`;
 if(!rows.length){body.innerHTML=`<tr><td colspan="7" class="empty">${q?'No subscriptions match that search.':'No subscription records found.'}</td></tr>`;return;}
 const manager=['owner','admin'].includes(adminRole);
 body.innerHTML=rows.map(s=>`<tr><td>${safe(s.student_ref)}</td><td>${safe(s.billing_interval==='year'?'Annual':s.billing_interval==='month'?'Monthly':'—')}</td><td><span class="tag ${['active','trialing'].includes(s.status)?'':'tag-neutral'}">${safe(s.status||'unknown')}</span></td><td>${formatDate(s.trial_end)}</td><td>${formatDate(s.status==='canceled'?s.ended_at:s.current_period_end||s.ended_at)}</td><td>${s.cancel_at_period_end?'Ends at period end':s.status==='canceled'?'Canceled':'—'}</td><td><div class="actions">${s.has_billing_account?'<button class="btn small portal-sub" data-id="'+safe(s.id)+'">Billing portal</button>':''}${manager&&s.status==='trialing'&&!s.cancel_at_period_end?'<label class="trial-extend-label"><span class="sr-only">Extend trial by</span><select class="trial-days" data-id="'+safe(s.id)+'" aria-label="Trial extension days"><option value="7">+7 days</option><option value="14">+14 days</option><option value="30">+30 days</option></select><button class="btn small extend-trial" data-id="'+safe(s.id)+'">Extend trial</button></label>':''}${manager&&s.cancel_at_period_end?'<button class="btn small resume-sub" data-id="'+safe(s.id)+'">Undo cancellation</button>':''}${manager&&['active','trialing'].includes(s.status)&&!s.cancel_at_period_end?'<button class="btn small cancel-sub" data-id="'+safe(s.id)+'">Cancel at period end</button>':''}${manager&&['active','trialing'].includes(s.status)?'<button class="btn small danger-button cancel-now-sub" data-id="'+safe(s.id)+'">Cancel now</button>':''}</div></td></tr>`).join('');
 body.querySelectorAll('.portal-sub').forEach(b=>b.onclick=()=>subscriptionAction('portal',b.dataset.id));
 body.querySelectorAll('.cancel-sub').forEach(b=>b.onclick=()=>subscriptionAction('cancel',b.dataset.id));
 body.querySelectorAll('.cancel-now-sub').forEach(b=>b.onclick=()=>subscriptionAction('cancel_now',b.dataset.id));
 body.querySelectorAll('.resume-sub').forEach(b=>b.onclick=()=>subscriptionAction('resume_cancel',b.dataset.id));
 body.querySelectorAll('.extend-trial').forEach(b=>b.onclick=()=>{const days=Number(body.querySelector('.trial-days[data-id="'+b.dataset.id+'"]')?.value);subscriptionAction('extend_trial',b.dataset.id,days)});
}
async function subscriptionAction(action,id,days){
 const sub=subscriptions.find(s=>s.id===id);if(!sub)return;
 if(action==='portal'){
  subStatus('Opening the Stripe billing portal…');
  const {data,error}=await supabase.functions.invoke('hacplus-admin-billing',{body:{action,id}});
  if(error||!data?.ok||!data.url){subStatus(data?.error||error?.message||'Billing portal could not be opened.');return;}
  location.assign(data.url);return;
 }
 if(action==='extend_trial'){
  if(![7,14,30].includes(days)){subStatus('Choose a 7, 14, or 30 day extension.');return;}
  if(!confirm(`Extend the trial for student ${sub.student_ref} by ${days} days? This moves the trial end date later.`))return;
 }else{
  const messages={
   cancel:`Schedule cancellation for student ${sub.student_ref} at the end of the current billing period? Premium access will remain until then.`,
   cancel_now:`Cancel the subscription for student ${sub.student_ref} immediately? Premium access will end now. This cannot be undone from HAC+.`,
   resume_cancel:`Undo the scheduled cancellation for student ${sub.student_ref}? The subscription will renew normally.`
  };
  if(!confirm(messages[action]))return;
 }
 subStatus('Saving subscription change…');
 const {data,error}=await supabase.functions.invoke('hacplus-admin-billing',{body:{action,id,days}});
 if(error||!data?.ok){subStatus(data?.error||error?.message||'The change could not be saved.');return;}
 subStatus(action==='cancel'?'Cancellation scheduled for the end of the billing period.':action==='cancel_now'?'Subscription canceled immediately.':action==='extend_trial'?'Trial extended by '+days+' days.':'Scheduled cancellation removed.');
 await loadSubscriptions();
}
async function adminOfferRequest(body){
 const {data,error}=await supabase.functions.invoke('hacplus-admin-billing',{body});
 if(error){
  let message=error.message||'Request failed.';
  try{
   const context=error.context;
   if(context&&typeof context.json==='function'){
    const details=await context.json();
    if(details?.error)message=details.error;
   }
  }catch{}
  throw new Error(message);
 }
 if(!data?.ok)throw new Error(data?.error||'Offer request failed.');
 return data;
}
function updateCampaignFields(){
 const type=root.querySelector('#campaign-type')?.value;
 const discount=root.querySelector('#campaign-discount-field'),trial=root.querySelector('#campaign-trial-field');
 if(discount)discount.hidden=type!=='discount';
 if(trial)trial.hidden=type!=='trial';
}
async function loadOffers(){
 const body=root.querySelector('#campaign-links');if(!body)return;
 body.innerHTML='<tr><td colspan="6" class="empty">Loading personalized links…</td></tr>';
 try{
  const data=await adminOfferRequest({action:'offers_list'});
  const rows=data.offers||[];
  body.innerHTML=rows.length?rows.map(o=>{const href=location.origin+base+'app/?offer='+encodeURIComponent(o.slug);return '<tr><td><strong>'+safe(o.display_name)+'</strong><small>'+safe(o.headline)+'</small></td><td>'+safe(o.offer_type==='trial'?o.trial_days+' day trial':o.discount_percent+'% off')+'</td><td>'+Number(o.redemption_count||0)+' / '+(o.max_redemptions??'∞')+'</td><td>'+formatDate(o.expires_at)+'</td><td><button class="btn small copy-campaign" data-link="'+safe(href)+'">Copy link</button></td><td><button class="btn small '+(o.enabled?'':'danger-button')+' toggle-campaign" data-id="'+safe(o.id)+'" data-enabled="'+String(o.enabled)+'">'+(o.enabled?'Active · Disable':'Disabled · Enable')+'</button></td></tr>';}).join(''):'<tr><td colspan="6" class="empty">No personalized links created yet.</td></tr>';
  body.querySelectorAll('.copy-campaign').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.link);campaignStatus('Personalized link copied.');}catch{campaignStatus(b.dataset.link);}});
  body.querySelectorAll('.toggle-campaign').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await adminOfferRequest({action:'offer_toggle',id:b.dataset.id,enabled:b.dataset.enabled!=='true'});await loadOffers();}catch(e){campaignStatus(e.message);b.disabled=false;}});
 }catch(e){body.innerHTML='<tr><td colspan="6" class="empty">'+safe(e.message)+'</td></tr>';}
}
function campaignStatus(message){const node=root.querySelector('#campaign-status');if(node)node.textContent=message||'';}
async function createCampaign(event){
 event.preventDefault();
 const button=root.querySelector('#create-campaign');if(button.disabled)return;
 const type=root.querySelector('#campaign-type').value;
 const payload={action:'offer_create',display_name:root.querySelector('#campaign-name').value.trim(),headline:root.querySelector('#campaign-headline').value.trim(),description:root.querySelector('#campaign-description').value.trim(),offer_type:type,max_redemptions:Number(root.querySelector('#campaign-limit').value)||1,expires_at:root.querySelector('#campaign-expiry').value||null};
 if(type==='discount')payload.discount_percent=Number(root.querySelector('#campaign-discount').value);
 else payload.trial_days=Number(root.querySelector('#campaign-trial').value);
 button.disabled=true;button.textContent='Creating secure offer…';campaignStatus('');
 try{
  const data=await adminOfferRequest(payload);
  if(!data.offer?.slug)throw new Error('The offer was saved but the server did not return its link. Refresh links to check it.');
  const href=location.origin+base+'app/?offer='+encodeURIComponent(data.offer.slug);
  campaignStatus('Created: '+href);
  await navigator.clipboard?.writeText(href).catch(()=>{});
  root.querySelector('#campaign-form').reset();updateCampaignFields();await loadOffers();
 }catch(e){campaignStatus(e.message||'Could not create the offer.');}
 finally{button.disabled=false;button.textContent='Create personalized link ↗';}
}
async function loadAllStudents(){
 const all=[];let offset=0,total=null;
 while(true){
  const {data,error,count}=await supabase.from('hac_student_access')
   .select('student_id,first_name,enabled,created_at,last_seen_at',{count:'exact'})
   .order('created_at',{ascending:false}).range(offset,offset+999);
  if(error)return {data:all,count:total,error};
  if(total===null)total=count??null;
  all.push(...(data||[]));
  if(!data||data.length<1000)break;
  offset+=data.length;
 }
 return {data:all,count:total,error:null};
}
async function loadData(){
 const since=new Date(Date.now()-7*86400000).toISOString(),day=new Date(Date.now()-86400000).toISOString();
 const [students,admins,events,active,visits,failures]=await Promise.all([
  loadAllStudents(),
  supabase.from('hacplus_admins').select('email,role,enabled,created_at').order('created_at'),
  supabase.from('hacplus_events').select('id,event_type,student_id,actor_email,ip_address,page_path,metadata,created_at').order('created_at',{ascending:false}).limit(100),
  supabase.from('hac_student_access').select('student_id',{count:'exact',head:true}).eq('enabled',true).gte('last_seen_at',since),
  supabase.from('hacplus_events').select('id',{count:'exact',head:true}).eq('event_type','page_view').gte('created_at',day),
  supabase.from('hacplus_events').select('id',{count:'exact',head:true}).in('event_type',['student_login_failed','student_refresh_failed']).gte('created_at',day)
 ]);
 const err=[students,admins,events,active,visits,failures].find(x=>x.error);
 if(err){status(err.error.message);return;}
 root.querySelector('#users').textContent=students.count??students.data.length;
 root.querySelector('#active').textContent=active.count??0;
 root.querySelector('#visits').textContent=visits.count??0;
 root.querySelector('#failures').textContent=failures.count?failures.count:'—';
 root.querySelector('#students').innerHTML=students.data.map(s=>`<tr><td><strong>${safe(s.first_name||'—')}</strong></td><td>${safe(String(s.student_id).slice(0,8))}…</td><td>${s.created_at?new Date(s.created_at).toLocaleDateString():'—'}</td><td>${s.last_seen_at?new Date(s.last_seen_at).toLocaleString():'—'}</td><td><span class="tag">${s.enabled?'Enabled':'Disabled'}</span></td></tr>`).join('')||'<tr><td colspan="5" class="empty">No student accounts yet.</td></tr>';
 root.querySelector('#admins').innerHTML=admins.data.map(a=>`<tr><td>${safe(a.email)}</td><td>${safe(a.role)}</td><td>${a.role==='owner'?'Owner':`<button class="btn small remove-admin" data-email="${safe(a.email)}">Remove</button>`}</td></tr>`).join('');
 root.querySelectorAll('.remove-admin').forEach(b=>b.onclick=()=>removeAdmin(b.dataset.email));
 root.querySelector('#events').innerHTML=events.data.map(e=>`<tr><td>${new Date(e.created_at).toLocaleString()}</td><td>${safe(e.event_type)}</td><td>${safe(e.actor_email||String(e.student_id||'').slice(0,8)||'—')}</td><td>${safe(e.ip_address||'Not recorded')}</td><td>${safe(e.page_path||e.metadata?.source||'—')}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No activity recorded yet.</td></tr>';
}
async function addAdmin(){
 const email=root.querySelector('#new-admin').value.trim().toLowerCase(),msg=root.querySelector('#admin-status');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){msg.textContent='Enter a valid email address.';return;}
 const {error}=await supabase.from('hacplus_admins').insert({email,role:'admin',enabled:true,added_by:user.email});
 msg.textContent=error?error.message:`${email} is authorized. They can sign in with Google or an email link.`;
 if(!error){root.querySelector('#new-admin').value='';await loadData();}
}
async function removeAdmin(email){
 if(email===(user.email||'').toLowerCase()){status('You cannot remove your own administrator access.');return;}
 if(!confirm(`Remove admin access for ${email}?`))return;
 const {error}=await supabase.from('hacplus_admins').delete().eq('email',email);
 status(error?error.message:`Removed ${email} from the admin allowlist.`);if(!error)await loadData();
}
if(supabase){supabase.auth.onAuthStateChange(()=>setTimeout(requireAdmin,0));requireAdmin();}else login('Supabase is not configured.');
