import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.js';
const base=import.meta.env.BASE_URL;
const root=document.querySelector('#admin');
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const supabase=config.supabaseUrl&&config.supabaseAnonKey?createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
let user=null;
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
 root.innerHTML=`<main class="wrap"><header class="top"><a class="brand" href="${base}">HAC<span>+</span> <small class="muted">/ ADMIN</small></a><div class="row"><span class="muted">${safe(user.email)} · ${safe(admin.role)}</span><button class="btn" id="signout">Sign out</button></div></header><div class="notice">Administrator access is restricted. Student identifiers are pseudonymous; IP addresses are retained for security and abuse review. Do not export or share them unnecessarily.</div><section class="grid"><article class="card stat"><small>REGISTERED STUDENT ACCOUNTS</small><strong id="users">—</strong></article><article class="card stat"><small>ACTIVE ACCOUNTS · 7 DAYS</small><strong id="active">—</strong></article><article class="card stat"><small>VISITS · 24 HOURS</small><strong id="visits">—</strong></article><article class="card stat"><small>REFRESH FAILURES · 24 HOURS</small><strong id="failures">—</strong></article></section><section class="layout"><article class="card"><h2 class="section-title">Student accounts</h2><div class="table-wrap"><table><thead><tr><th>Student ref</th><th>Created</th><th>Last seen</th><th>Status</th></tr></thead><tbody id="students"><tr><td colspan="4" class="empty">Loading…</td></tr></tbody></table></div></article><article class="card"><h2 class="section-title">Administrator access</h2><div class="field"><label for="new-admin">ADD ADMIN EMAIL</label><input id="new-admin" type="email" placeholder="name@example.com"></div><button class="btn primary" id="add-admin">Authorize email</button><p class="status" id="admin-status"></p><div class="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th></th></tr></thead><tbody id="admins"></tbody></table></div></article></section><section class="card" style="margin-top:14px"><div class="toolbar"><h2>Recent activity & IP addresses</h2><button class="btn small" id="reload">Refresh data</button></div><div class="table-wrap"><table><thead><tr><th>Time</th><th>Event</th><th>Student / actor</th><th>IP address</th><th>Page / details</th></tr></thead><tbody id="events"><tr><td colspan="5" class="empty">Loading…</td></tr></tbody></table></div></section><p class="footer">HAC+ private administration · All data access is enforced by Supabase Row Level Security.</p></main>`;
 root.querySelector('#signout').onclick=async()=>{await supabase.auth.signOut();login('Signed out.')};
 root.querySelector('#reload').onclick=loadData;
 root.querySelector('#add-admin').onclick=addAdmin;
 await loadData();
}
async function loadData(){
 const since=new Date(Date.now()-7*86400000).toISOString(),day=new Date(Date.now()-86400000).toISOString();
 const [students,admins,events,active,visits,failures]=await Promise.all([
  supabase.from('hac_student_access').select('student_id,enabled,created_at,last_seen_at',{count:'exact'}).order('last_seen_at',{ascending:false}).limit(100),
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
 root.querySelector('#students').innerHTML=students.data.map(s=>`<tr><td>${safe(String(s.student_id).slice(0,8))}…</td><td>${new Date(s.created_at).toLocaleDateString()}</td><td>${new Date(s.last_seen_at).toLocaleString()}</td><td><span class="tag">${s.enabled?'Enabled':'Disabled'}</span></td></tr>`).join('')||'<tr><td colspan="4" class="empty">No student accounts yet.</td></tr>';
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
