(function(){
  const SUPABASE_URL='https://icmoskjyhldsqcyxhxui.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY='sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO';
  const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'lovers-gh-admin-auth-v1'}});
  async function rpc(name,args={}){const {data,error}=await db.rpc(name,args);if(error){error.operation=`rpc:${name}`;throw error;}return data;}
  async function api(action,extra={}){const {data,error}=await db.functions.invoke('admin-api',{body:{action,...extra}});if(error){error.operation=`edge:admin-api:${action}`;throw error;}if(data?.error){const e=new Error(data.error);e.operation=`edge:admin-api:${action}`;throw e;}return data;}
  window.AdminApp=window.AdminApp||{};Object.assign(window.AdminApp,{db,rpc,api,SUPABASE_URL});
})();
