(function(){
 async function authenticate(){const {db,rpc}=AdminApp;const {data:{session},error:sErr}=await db.auth.getSession();if(sErr||!session)throw new Error('No authenticated administrator session. Sign in again.');const {data:{user},error:uErr}=await db.auth.getUser();if(uErr||!user)throw new Error('Could not verify the signed-in user.');const access=await rpc('admin_is_authorized');if(!access?.authorized||!access.role)throw new Error('This account does not have an active LOVERS GH administrator role.');AdminApp.identity={user,role:access.role};
   const freshness=await rpc('admin_check_session_freshness');
   if(freshness?.registered && freshness?.fresh && !freshness?.revoked){const touch=await rpc('admin_touch_session');if(!touch?.active)throw new Error('This administrator session is not active. Sign in again.');}
   else{
     if(freshness?.revoked)throw new Error('This administrator session was revoked. Sign in again to create a new session.');
     let fresh=0;try{fresh=Number(sessionStorage.getItem('lgh_admin_fresh_login')||0);}catch(_){}const signedAt=user.last_sign_in_at?new Date(user.last_sign_in_at).getTime():0;
     if(!fresh||Date.now()-fresh>15*60*1000||!signedAt||Date.now()-signedAt>15*60*1000)throw new Error('This administrator session is not registered or has expired after inactivity. Sign in again.');
     const reg=await rpc('admin_register_session',{p_user_agent:String(navigator.userAgent||'').slice(0,500)});if(!reg?.registered)throw new Error('The administrator session could not be registered.');
   }
   AdminApp.sessionActive=true;return true;
 }
 async function signOut(){try{clearInterval(AdminApp.heartbeat);await AdminApp.db.auth.signOut();}finally{try{sessionStorage.removeItem('lgh_admin_fresh_login');}catch(_){}location.replace('login.html');}}
 function watch(){clearInterval(AdminApp.heartbeat);AdminApp.heartbeat=setInterval(async()=>{try{const s=await AdminApp.rpc('admin_touch_session');if(!s?.active){AdminUtils.toast('This administrator session has been revoked.','error');await signOut();}}catch(e){const el=document.getElementById('sessionStatus');if(el)el.textContent=`Session check could not complete. ${AdminUtils.userMessage(e)}`;}},60000);}
 AdminApp=window.AdminApp||{};Object.assign(AdminApp,{authenticate,signOut,watch});
 window.addEventListener('storage',e=>{if(e.key==='lovers-gh-admin-force-signout')signOut();});
})();
