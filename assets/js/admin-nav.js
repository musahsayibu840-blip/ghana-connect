(async function(){
"use strict";
const URL="https://icmoskjyhldsqcyxhxui.supabase.co";
const KEY="sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO";
try {
 const client=window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true}});
 const {data:{session}}=await client.auth.getSession();
 if(!session)return;
 const {data,error}=await client.rpc("admin_is_authorized");
 if(!error&&data?.authorized){const item=document.getElementById("adminNavItem");if(item)item.hidden=false;}
} catch(error){console.warn("Admin navigation remains hidden.",error);}
})();