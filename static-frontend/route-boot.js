// Loads the page bundle assigned to this URL by the admin-controlled site setting.
const base=import.meta.env.BASE_URL||'/';
const current=location.pathname.endsWith('/')?location.pathname:location.pathname+'/';
const appPath=(base+'app/').replace(/\\/+/g,'/');
const isApp=current===appPath;
const anon=import.meta.env.VITE_SUPABASE_ANON_KEY||'';
(async()=>{
 let swapped=false;
 try{
  const response=await fetch('https://bxwjrorpvgvuhmbevnnq.supabase.co/rest/v1/hacplus_site_settings?id=eq.1&select=swap_home_app',{headers:{apikey:anon,Authorization:'Bearer '+anon}});
  const settings=response.ok?await response.json():[];
  swapped=settings?.[0]?.swap_home_app===true;
 }catch{ /* Keep the current directory assignment if settings cannot be reached. */ }
 const loadPrivate=swapped?isApp:!isApp;
 if(loadPrivate) await import('./src/main.js');
 else await import('./app/app.js');
})().catch(error=>{
 console.error('[HAC+] Could not load the selected page bundle.',error);
 document.querySelector('#app')?.replaceChildren(Object.assign(document.createElement('p'),{textContent:'HAC+ could not load. Please refresh the page.'}));
});
