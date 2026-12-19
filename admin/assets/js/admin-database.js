(function(){
  'use strict';
  const SUPABASE_URL='https://icmoskjyhldsqcyxhxui.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY='sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO';
  const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'lovers-gh-admin-auth-v1'}});
  async function rpc(name,args={}){const {data,error}=await db.rpc(name,args);if(error){error.operation=`rpc:${name}`;throw error;}return data;}
  async function readFunctionError(error){
    let payload=null,status=null;
    try{
      const context=error?.context;
      if(context instanceof Response){status=context.status;const clone=context.clone();const type=clone.headers.get('content-type')||'';if(type.includes('json'))payload=await clone.json();else payload={message:(await clone.text()).slice(0,1000)};}
      else if(context&&typeof context==='object'){status=context.status||null;payload=context;}
      else if(typeof context==='string')payload={message:context};
    }catch(_){}
    const raw=payload?.message||payload?.error||error?.message||'Unknown Edge Function error';
    let friendly=raw;
    if(status===404||/not found|function.*not deployed/i.test(raw))friendly='The admin API service is not deployed or its name is incorrect. Deploy the admin-api Edge Function to this Supabase project.';
    else if(status===401||/unauthori[sz]ed|invalid.*session|authentication required/i.test(raw))friendly='Your administrator session could not be verified. Sign out and sign in again.';
    else if(status===403||/forbidden|role cannot|access denied/i.test(raw))friendly='Your administrator role does not have permission to use this service.';
    else if(error?.name==='FunctionsFetchError'||/failed to send a request|failed to fetch|network/i.test(raw))friendly='The admin API service could not be reached. Check your connection, then confirm that admin-api is deployed and its function logs contain no startup error.';
    else if(status>=500)friendly='The admin API service encountered a server problem. Open its Supabase function logs for the full error.';
    const enriched=new Error(friendly);enriched.code=payload?.code||error?.code||'not supplied';enriched.httpStatus=status||null;enriched.technicalMessage=raw;enriched.operation=error?.operation||'edge:admin-api';enriched.name=error?.name||'AdminApiError';return enriched;
  }
  async function api(action,extra={}){
    const {data,error}=await db.functions.invoke('admin-api',{body:{action,...extra}});
    if(error){error.operation=`edge:admin-api:${action}`;throw await readFunctionError(error);}
    if(data?.error){const e=new Error(data.error);e.operation=`edge:admin-api:${action}`;e.code=data.code||'not supplied';e.httpStatus=data.httpStatus||null;e.technicalMessage=data.error;throw e;}
    return data;
  }
  window.AdminApp=window.AdminApp||{};Object.assign(window.AdminApp,{db,rpc,api,SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY});
})();
