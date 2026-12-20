(()=>{'use strict';
const SUPABASE_URL='https://icmoskjyhldsqcyxhxui.supabase.co';
const SUPABASE_KEY='sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO';
const AI_FUNCTION='ai-assistant';
const $=id=>document.getElementById(id);
let db=window.ghanaConnectSupabase||window.supabaseClient||null,currentUser=null,conversations=[],activeId=null,sending=false,toastTimer=null,subscription=null;
if(!db){if(!window.supabase?.createClient){$('notice').textContent='Supabase client did not load. Refresh the page and try again.';$('notice').classList.add('show');return;}db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:true,flowType:'pkce'}});}
window.ghanaConnectSupabase=db;window.supabaseClient=db;
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function initials(v){let p=String(v||'Member').trim().split(/\s+/).filter(Boolean);return(p.length>1?p[0][0]+p[p.length-1][0]:(p[0]||'M').slice(0,2)).toUpperCase();}
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3200);}
function showNotice(s,success=false){$('notice').textContent=s;$('notice').className='notice show'+(success?' success':'');}
function hideNotice(){$('notice').className='notice';}
function relativeTime(v){let t=new Date(v).getTime();if(!Number.isFinite(t))return'';let n=(Date.now()-t)/1000;return n<60?'now':n<3600?Math.floor(n/60)+'m':n<86400?Math.floor(n/3600)+'h':new Date(v).toLocaleDateString('en-GH',{day:'numeric',month:'short'});}
function activeConversation(){return conversations.find(c=>c.id===activeId)||null;}
function welcome(){return `<div class="welcome"><div class="welcome-icon"><i class="fa-solid fa-wand-magic-sparkles"></i></div><h2>What would you like to work on?</h2><p>Think clearly, communicate confidently and turn ideas into practical next steps.</p><div class="suggestions"><button class="suggestion" data-prompt="Help me write a confident, respectful first message to someone I would like to know better."><i class="fa-regular fa-message"></i>Write a thoughtful message</button><button class="suggestion" data-prompt="Teach me a useful concept step by step, with a simple example and a short exercise."><i class="fa-solid fa-graduation-cap"></i>Teach me something new</button><button class="suggestion" data-prompt="Help me evaluate an idea. Challenge my assumptions, identify risks and suggest a practical plan."><i class="fa-solid fa-lightbulb"></i>Stress-test an idea</button><button class="suggestion" data-prompt="Help me plan my week with realistic priorities and clear actions."><i class="fa-regular fa-calendar-check"></i>Plan my next steps</button></div></div>`;}
function renderList(){$('conversationList').innerHTML=conversations.length?conversations.map(c=>`<button class="conversation ${c.id===activeId?'active':''}" data-id="${escapeHtml(c.id)}"><i class="fa-regular fa-message"></i><span class="conversation-title">${escapeHtml(c.title||'New conversation')}</span><span class="conversation-date">${escapeHtml(relativeTime(c.updated_at||c.updatedAt||c.created_at))}</span></button>`).join(''):'<div class="rail-note">No saved conversations yet. Start a new chat.</div>';}
function renderMessages(){let c=activeConversation(),root=$('messages');if(!c||!c.messages?.length){root.innerHTML=welcome();return;}root.innerHTML=c.messages.map(m=>{let user=m.role==='user';let body=user?escapeHtml(m.content).replace(/\n/g,'<br>'):escapeHtml(m.content).replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\n/g,'<br>');return `<article class="message-row ${user?'user':'assistant'}"><div class="message-avatar"><i class="fa-solid ${user?'fa-user':'fa-wand-magic-sparkles'}"></i></div><div class="message-content"><div class="message-meta"><span>${user?'You':'LOVERS GH AI'}</span><span>·</span><span>${escapeHtml(relativeTime(m.created_at||m.createdAt))}</span></div><div class="bubble">${body}</div></div></article>`;}).join('');root.scrollTop=root.scrollHeight;}
function showTyping(){let d=document.createElement('div');d.id='typing';d.className='message-row assistant';d.innerHTML='<div class="message-avatar"><i class="fa-solid fa-wand-magic-sparkles"></i></div><div class="message-content"><div class="message-meta">LOVERS GH AI · Thinking</div><div class="bubble"><div class="typing"><span></span><span></span><span></span></div></div></div>';$('messages').appendChild(d);$('messages').scrollTop=$('messages').scrollHeight;}
function removeTyping(){$('typing')?.remove();}
function newConversation(){activeId=null;renderList();renderMessages();$('messageInput').focus();}
async function createConversation(firstMessage){let title=String(firstMessage||'New conversation').replace(/\s+/g,' ').trim().slice(0,55)||'New conversation';let {data,error}=await db.from('ai_conversations').insert({user_id:currentUser.id,title}).select('*').single();if(error)throw error;let c={...data,messages:[]};conversations.unshift(c);activeId=c.id;renderList();renderMessages();return c;}
async function loadMessages(conversationId){let {data,error}=await db.from('ai_messages').select('id,conversation_id,user_id,role,content,created_at').eq('conversation_id',conversationId).eq('user_id',currentUser.id).order('created_at',{ascending:true});if(error)throw error;let c=conversations.find(x=>x.id===conversationId);if(c)c.messages=data||[];renderMessages();}
async function importOldBrowserChatsIfNeeded(){const key='lovers_gh_ai_chats_v2:'+currentUser.id;let raw;try{raw=localStorage.getItem(key);}catch{return;}if(!raw)return;let old;try{old=JSON.parse(raw);}catch{return;}if(!Array.isArray(old)||!old.length)return;let imported=0;for(const item of old){if(!item||!Array.isArray(item.messages)||!item.messages.length)continue;let {data:conv,error}=await db.from('ai_conversations').insert({user_id:currentUser.id,title:String(item.title||'Imported conversation').slice(0,120),created_at:item.createdAt||new Date().toISOString(),updated_at:item.updatedAt||new Date().toISOString()}).select('*').single();if(error)throw error;for(const msg of item.messages){if(!msg||!['user','assistant'].includes(msg.role)||typeof msg.content!=='string')continue;let {error:me}=await db.from('ai_messages').insert({conversation_id:conv.id,user_id:currentUser.id,role:msg.role,content:msg.content,created_at:msg.createdAt||new Date().toISOString()});if(me)throw me;}imported++;}if(imported){try{localStorage.removeItem(key);}catch{}toast('Your previous browser chats were moved into your account.');}}
async function loadConversations(){let {data,error}=await db.from('ai_conversations').select('id,user_id,title,created_at,updated_at').eq('user_id',currentUser.id).order('updated_at',{ascending:false}).limit(100);if(error)throw error;if(!(data||[]).length){await importOldBrowserChatsIfNeeded();let retry=await db.from('ai_conversations').select('id,user_id,title,created_at,updated_at').eq('user_id',currentUser.id).order('updated_at',{ascending:false}).limit(100);if(retry.error)throw retry.error;data=retry.data;}conversations=(data||[]).map(c=>({...c,messages:[]}));renderList();if(conversations.length){activeId=conversations[0].id;await loadMessages(activeId);}else{activeId=null;renderMessages();}}
async function insertMessage(c,role,content){let {data,error}=await db.from('ai_messages').insert({conversation_id:c.id,user_id:currentUser.id,role,content}).select('*').single();if(error)throw error;c.messages.push(data);return data;}
async function updateConversation(c,title){let patch={updated_at:new Date().toISOString()};if(title)patch.title=title;let {data,error}=await db.from('ai_conversations').update(patch).eq('id',c.id).eq('user_id',currentUser.id).select('*').single();if(error)throw error;Object.assign(c,data);}
function resizeInput(){let el=$('messageInput');el.style.height='auto';el.style.height=Math.min(el.scrollHeight,145)+'px';}
async function invokeAI(message,conversationId){let {data,error}=await db.functions.invoke(AI_FUNCTION,{body:{message,conversation_id:conversationId}});if(!error)return data;let payload=null;try{if(error.context instanceof Response)payload=await error.context.clone().json();}catch{}let e=new Error(payload?.error||error.message||'The AI request failed.');e.status=error.context?.status||0;throw e;}
async function sendMessage(raw){let message=String(raw||'').trim();if(!message||sending)return;if(message.length>4000){toast('Maximum message length is 4,000 characters.');return;}sending=true;$('sendBtn').disabled=true;$('messageInput').disabled=true;hideNotice();$('assistantStatus').textContent='Generating a response…';let c=activeConversation();try{if(!c)c=await createConversation(message);await insertMessage(c,'user',message);await updateConversation(c,c.messages.filter(m=>m.role==='user').length===1?message.replace(/\s+/g,' ').slice(0,55):null);renderList();renderMessages();$('messageInput').value='';$('charCount').textContent='0';resizeInput();showTyping();let result=await invokeAI(message,c.id);removeTyping();if(!result||result.success!==true||typeof result.reply!=='string')throw new Error(result?.error||'The AI returned an unexpected response.');await insertMessage(c,'assistant',result.reply);await updateConversation(c);renderList();renderMessages();$('assistantStatus').textContent='Ready to help';}catch(e){removeTyping();console.error('AI chat operation failed:',e);showNotice(e.message||'Could not save or send this message. Please try again.');toast('Message was not fully saved.');if(c){try{await loadMessages(c.id);}catch{}}}finally{sending=false;$('sendBtn').disabled=false;$('messageInput').disabled=false;$('messageInput').focus();$('assistantStatus').textContent='Ready to help';}}
function resolveAvatar(profile,user){let fields=['avatar_url','profile_picture_url','profile_image_url','profile_photo_url','profile_picture','profile_image','photo_url','image_url','avatar','picture'];for(let k of fields)if(typeof profile?.[k]==='string'&&profile[k].trim())return profile[k].trim();return user?.user_metadata?.avatar_url||user?.user_metadata?.picture||user?.user_metadata?.profile_photo_url||null;}
async function publicAvatar(path){if(!path)return null;if(/^https?:\/\//i.test(path)||path.startsWith('data:'))return path;let clean=String(path).replace(/^\/+/,''),buckets=['avatars','profile-photos','profile-images','profile_pictures','profile-pictures'];let first=clean.split('/')[0];if(buckets.includes(first)){buckets=[first,...buckets.filter(x=>x!==first)];clean=clean.slice(first.length+1);}for(const bucket of buckets){try{let pub=db.storage.from(bucket).getPublicUrl(clean).data?.publicUrl;if(pub)return pub;let signed=await db.storage.from(bucket).createSignedUrl(clean,3600);if(!signed.error&&signed.data?.signedUrl)return signed.data.signedUrl;}catch(e){}}return null;}
function setAvatar(name,url){
 const fallback=initials(name);
 const sidebarFallback=$('sidebarAvatar');
 const sidebarImage=$('sidebarAvatarImage');
 if(sidebarImage&&sidebarFallback){
  if(url){sidebarImage.src=url;sidebarImage.hidden=false;sidebarFallback.hidden=true;}
  else{sidebarImage.hidden=true;sidebarFallback.hidden=false;sidebarFallback.textContent=fallback;}
 }
 const topAvatar=$('topAvatar');
 if(topAvatar){
  topAvatar.replaceChildren();
  if(url){
   const img=new Image();img.src=url;img.alt='Profile photo';img.referrerPolicy='no-referrer';
   img.onerror=()=>{topAvatar.replaceChildren();topAvatar.textContent=fallback;};
   img.style.width='100%';img.style.height='100%';img.style.objectFit='cover';img.style.borderRadius='inherit';
   topAvatar.appendChild(img);
  }else topAvatar.textContent=fallback;
 }
}
async function loadProfile(){let {data:p,error}=await db.from('profiles').select('*').eq('id',currentUser.id).maybeSingle();if(error)console.warn('profiles lookup:',error.message);let profile=p||{};let alt=await db.from('public_profiles').select('*').eq('id',currentUser.id).maybeSingle();if(!alt.error&&alt.data)profile={...alt.data,...profile};let name=profile?.full_name||currentUser.user_metadata?.full_name||currentUser.user_metadata?.name||currentUser.email?.split('@')[0]||'Member';$('sidebarUserName').textContent=name;let photo=await publicAvatar(resolveAvatar(profile,currentUser));setAvatar(name,photo);}
async function checkMembership(){
 const el=$('sidebarUserPlan');
 if(!el)return;
 el.textContent='Checking membership...';
 try{
  if(!db)throw new Error('Supabase client is not initialized.');
  if(!currentUser?.id)throw new Error('No authenticated user is available for the membership check.');

  // Read this signed-in user's subscription records directly from Supabase.
  // Do not trust browser storage or a client-supplied premium flag.
  const {data:rows,error:subError}=await db
   .from('user_subscriptions')
   .select('id,user_id,plan_id,status,current_period_end,created_at')
   .eq('user_id',currentUser.id)
   .order('created_at',{ascending:false})
   .limit(20);

  if(subError)throw subError;
  const subscriptions=Array.isArray(rows)?rows:[];
  if(!subscriptions.length){
   subscription=null;
   el.textContent='Free member';
   return;
  }

  const planIds=[...new Set(subscriptions.map(row=>row.plan_id).filter(Boolean))];
  if(!planIds.length){
   subscription=null;
   el.textContent='Free member';
   return;
  }

  const {data:plans,error:planError}=await db
   .from('subscription_plans')
   .select('id,plan_code')
   .in('id',planIds);

  if(planError)throw planError;
  const planById=new Map((plans||[]).map(plan=>[String(plan.id),plan]));
  const now=Date.now();

  // Premium is granted only by an active Premium plan whose recorded
  // billing period has not ended. Expired/missing subscriptions resolve to Free.
  const validPremium=subscriptions.find(row=>{
   const plan=planById.get(String(row.plan_id));
   const status=String(row.status||'').trim().toLowerCase();
   const planCode=String(plan?.plan_code||'').trim().toLowerCase();
   const expiry=Date.parse(row.current_period_end||'');
   return status==='active' &&
    planCode.startsWith('premium') &&
    Number.isFinite(expiry) &&
    expiry>now;
  });

  subscription=validPremium||null;
  el.textContent=validPremium?'Premium member':'Free member';
 }catch(e){
  console.error('AI assistant direct membership lookup failed:',e);
  el.textContent='Membership status unavailable';
 }
}
async function setup(){let {data,error}=await db.auth.getUser();if(error)throw error;currentUser=data?.user;if(!currentUser){location.replace('index.html?next='+encodeURIComponent('ai-assistant.html'));return false;}await loadProfile();await checkMembership();return true;}
function exportChat(){let c=activeConversation();if(!c?.messages?.length){toast('There is no conversation to export.');return;}let content=[`LOVERS GH AI — ${c.title}`,'',...c.messages.map(m=>`${m.role==='user'?'YOU':'LOVERS GH AI'}\n${m.content}\n`)].join('\n');let url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='lovers-gh-ai-'+new Date().toISOString().slice(0,10)+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function deleteChat(){let c=activeConversation();if(!c)return;if(!confirm('Permanently delete this conversation and its messages from your account?'))return;try{let {error}=await db.from('ai_conversations').delete().eq('id',c.id).eq('user_id',currentUser.id);if(error)throw error;conversations=conversations.filter(x=>x.id!==c.id);activeId=conversations[0]?.id||null;if(activeId)await loadMessages(activeId);else renderMessages();renderList();toast('Conversation deleted.');}catch(e){showNotice('Could not delete conversation: '+e.message);}}
function bind(){let close=()=>{$('sidebar').classList.remove('open');$('sidebarOverlay').classList.remove('show');};$('menu').onclick=()=>{$('sidebar').classList.add('open');$('sidebarOverlay').classList.add('show');};$('sidebarOverlay').onclick=close;document.querySelectorAll('.nav-link').forEach(a=>a.addEventListener('click',close));$('liveNavToggle').onclick=()=>{$('liveNavSubmenu').classList.toggle('open');};$('newChat').onclick=newConversation;$('mobileNew').onclick=newConversation;$('conversationList').onclick=async e=>{let b=e.target.closest('[data-id]');if(!b)return;activeId=b.dataset.id;renderList();try{await loadMessages(activeId);hideNotice();}catch(err){showNotice('Could not load this conversation: '+err.message);}};$('chatForm').onsubmit=e=>{e.preventDefault();sendMessage($('messageInput').value);};$('messageInput').oninput=()=>{$('charCount').textContent=$('messageInput').value.length;resizeInput();};$('messageInput').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('chatForm').requestSubmit();}};$('messages').onclick=e=>{let p=e.target.closest('[data-prompt]')?.dataset.prompt;if(p)sendMessage(p);};$('exportBtn').onclick=exportChat;$('deleteBtn').onclick=deleteChat;$('logoutButton').onclick=async()=>{let {error}=await db.auth.signOut();if(error){toast('Could not log out: '+error.message);return;}location.replace('index.html');};}
async function init(){bind();try{let ok=await setup();if(!ok)return;await loadConversations();}catch(e){console.error('AI assistant initialization:',e);showNotice('Could not load your account or saved conversations. Check the database setup and refresh. '+e.message);}$('assistantStatus').textContent='Ready to help';db.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')location.replace('index.html');});}
init();
})();
