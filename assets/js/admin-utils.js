(function(){
  const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatDate=(v,time=false)=>{if(!v)return '—';const d=new Date(v);if(Number.isNaN(d.getTime()))return '—';const opts=time?{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Africa/Accra'}:{day:'2-digit',month:'short',year:'numeric',timeZone:'Africa/Accra'};return new Intl.DateTimeFormat('en-GB',opts).format(d);};
  const number=v=>Number(v||0).toLocaleString();
  const initials=v=>String(v||'LG').split('@')[0].split(/[ ._-]/).filter(Boolean).slice(0,2).map(x=>x[0]?.toUpperCase()).join('')||'LG';
  const el=id=>document.getElementById(id);
  const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const HIDDEN_KEYS=/password|secret|access.?token|refresh.?token|api.?key|service.?role|webhook.?secret|private.?key|prompt|transcript|raw.?payload/i;
  const LABELS={
    id:'Record reference',user_id:'Posted by (member reference)',actor_id:'Administrator reference',created_by:'Created by',owner_id:'Owner reference',profile_id:'Member reference',community_id:'Community reference',post_id:'Post reference',event_id:'Event reference',conversation_id:'Conversation reference',ticket_id:'Ticket reference',target_id:'Related record reference',
    full_name:'Full name',display_name:'Display name',email:'Email address',phone:'Phone number',phone_number:'Phone number',country:'Country',region:'Region',city:'City',occupation:'Occupation',relationship_goal:'Relationship goal',verification_status:'Verification status',phone_verified_at:'Phone verification date',email_verified_at:'Email verification date',account_status:'Account status',status:'Status',visibility:'Who can see it',content:'Post content',caption:'Caption',title:'Title',description:'Description',name:'Name',bio:'About this person',
    created_at:'Date created',updated_at:'Last updated',published_at:'Published on',deleted_at:'Date removed',resolved_at:'Date resolved',last_seen_at:'Last active',expires_at:'Expires on',start_at:'Starts on',end_at:'Ends on',event_date:'Event date',
    is_active:'Active',is_verified:'Verified',is_public:'Public',is_current:'Current session',is_paid:'Payment completed',is_published:'Published',
    amount_pesewas:'Amount',amount_minor:'Amount (minor currency units)',currency:'Currency',payment_reference:'Payment reference',reference:'Payment reference',provider:'Payment provider',payment_status:'Payment status',subscription_status:'Subscription status',plan_name:'Plan',
    device_label:'Device',admin_role:'Administrator role',role:'Role',action:'Action taken',event_type:'Activity type',target_label:'Related item',target_email:'Related account',actor_email:'Administrator email',
    payout_name_snapshot:'Recipient name',payout_network_snapshot:'Mobile money network',payout_number_snapshot:'Payout number',priority:'Priority',category:'Category',assigned_to:'Assigned staff member',assigned_at:'Assigned on',subject:'Subject',message_count:'Number of messages',
    media_type:'Media type',file_name:'File name',file_size:'File size',mime_type:'File type',sort_order:'Display order',member_count:'Number of members',participant_count:'Number of participants',
    report_type:'Report type',report_reason:'Reason for report',decision:'Review decision',notes:'Administrator notes',moderation_status:'Moderation status',
    plan_id:'Plan reference',price_id:'Price reference',interval:'Billing period',amount:'Amount',country_code:'Country code',
  };
  const TABLE_LABELS={posts:'posts',post_media:'post media files',post_comments:'comments',post_likes:'likes',post_reposts:'reposts',post_saves:'saved posts',post_reports:'post reports',communities:'communities',community_posts:'community posts',community_members:'community members',community_reports:'community reports',community_join_requests:'join requests',community_categories:'community categories',community_polls:'community polls',community_poll_options:'poll options',community_poll_votes:'poll votes',community_comments:'community comments',community_reactions:'reactions',community_bookmarks:'bookmarks',community_rules:'community rules',community_bans:'community bans',community_appeals:'appeals',community_invitations:'invitations',community_moderation_actions:'moderation actions',matches:'matches',message_reports:'message reports',message_requests:'message requests',user_blocks:'blocked accounts',conversations:'conversations',conversation_members:'conversation members',messages:'messages',message_attachments:'message attachments',message_reactions:'message reactions',message_receipts:'message receipts',notifications:'notifications',events:'events',event_tickets:'tickets',event_ticket_scans:'ticket scans',event_scanners:'event staff',event_withdrawal_requests:'withdrawal requests',event_organizer_payout_methods:'payout methods',live_rooms:'live rooms',live_participants:'live participants',live_room_blocks:'room restrictions',user_stories:'stories',user_story_views:'story views',user_story_reactions:'story reactions',user_story_replies:'story replies',user_story_audience:'story audience records',businesses:'business listings',user_subscriptions:'subscriptions',subscription_payments:'payment records',subscription_plans:'subscription plans',subscription_prices:'subscription prices',subscription_webhook_events:'payment notifications',support_tickets:'support tickets',support_messages:'support messages',support_attachments:'support attachments',support_staff:'support team members',support_articles:'help articles',support_categories:'support categories',support_settings:'support settings',ai_conversations:'AI conversations',ai_messages:'AI activity records',profiles:'member profiles',public_profiles:'public profiles',admin_audit:'administrative activities',admin_sessions:'administrator sessions'};
  function humanLabel(key){if(LABELS[key])return LABELS[key];return String(key||'').replace(/^is_/,'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());}
  function tableLabel(key){return TABLE_LABELS[key]||humanLabel(key).toLowerCase();}
  function toast(message,type='info'){let n=el('adminToast');if(!n){n=document.createElement('div');n.id='adminToast';n.className='toast';n.hidden=true;document.body.appendChild(n);}n.textContent=message;n.className=`toast ${type}`;n.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.hidden=true,6000);}
  function errorBox(err,context='Request'){const msg=err?.message||String(err||'Unknown error');return `<div class="error-state"><b>${escapeHTML(context)} could not be completed</b><br>${escapeHTML(msg)}<br><small>Open the troubleshooting details if this keeps happening. Error code: ${escapeHTML(err?.code||'not supplied')}</small></div>`;}
  function empty(message){return `<div class="empty">${escapeHTML(message)}</div>`;}
  function pill(status){const s=String(status||'unknown').toLowerCase();const cls=['active','approved','published','resolved','complete','success','verified','paid'].includes(s)?'success':['pending','open','in_progress','waiting_for_user','held','unknown','draft'].includes(s)?'warning':['banned','blocked','suspended','rejected','failed','closed','cancelled','inactive'].includes(s)?'danger':'';const label=String(status??'Not set').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());return `<span class="pill ${cls}">${escapeHTML(label)}</span>`;}
  function shortReference(value){const s=String(value??'');return UUID_RE.test(s)?`${s.slice(0,8)}…${s.slice(-6)}`:s;}
  function isDateField(key){return /(^date$|_at$|_date$|^created$|^updated$|^last_seen$)/i.test(key);}
  function formatValue(key,value,row={}){
    if(value===null||value===undefined||value==='')return '<span class="muted">Not provided</span>';
    if(HIDDEN_KEYS.test(key))return '<span class="muted">Hidden for security</span>';
    if(isDateField(key)){const d=formatDate(value,/(_at|time|last_seen)/i.test(key));return `<span>${escapeHTML(d)}</span>`;}
    if(typeof value==='boolean')return pill(value?'Yes':'No');
    if(key==='status'||key.endsWith('_status')||key==='decision'||key==='verification_status')return pill(value);
    if(key==='visibility'){
      const visibility=String(value).toLowerCase().replaceAll('_',' ');
      const readable=visibility==='public'?'Public':visibility==='private'?'Private':visibility==='friends'?'Friends only':visibility.replace(/\b\w/g,c=>c.toUpperCase());
      return `<span>${escapeHTML(readable)}</span>`;
    }
    if(key==='amount_pesewas'&&row.currency){const amount=Number(value)/100;if(Number.isFinite(amount)){try{return `<strong>${escapeHTML(new Intl.NumberFormat('en-GH',{style:'currency',currency:String(row.currency)}).format(amount))}</strong>`;}catch(_){return `<strong>${escapeHTML(String(row.currency))} ${amount.toFixed(2)}</strong>`;}}}
    if(typeof value==='object'){if(Array.isArray(value))return `<span>${number(value.length)} item${value.length===1?'':'s'}</span>`;return '<span class="muted">Additional information available</span>';}
    const s=String(value);if(UUID_RE.test(s))return `<span title="${escapeHTML(s)}">${escapeHTML(shortReference(s))}</span>`;
    return `<span title="${escapeHTML(s)}">${escapeHTML(s.length>110?s.slice(0,107)+'…':s)}</span>`;
  }
  function renderCell(key,value,row){return formatValue(key,value,row);}
  function renderTable(rows,opts={}){
    if(!Array.isArray(rows)||!rows.length)return empty(opts.empty||'There are no records to show yet.');
    const columns=opts.columns||Object.keys(rows[0]).filter(k=>!HIDDEN_KEYS.test(k)&&!['payload','body','content','prompt','response','transcript'].includes(k)).slice(0,7);
    return `<div class="table-wrap"><table><thead><tr>${columns.map(k=>`<th>${escapeHTML(humanLabel(k))}</th>`).join('')}${opts.actions?'<th>Available actions</th>':''}</tr></thead><tbody>${rows.map((row,i)=>`<tr>${columns.map(k=>`<td>${renderCell(k,row[k],row)}</td>`).join('')}${opts.actions?`<td><div class="table-actions">${opts.actions(row,i)}</div></td>`:''}</tr>`).join('')}</tbody></table></div>`;
  }
  function detailTitle(row,opts){
    if(opts.module==='posts')return 'Post details';
    if(opts.module==='post_comments')return 'Comment details';
    if(opts.module==='post_reports')return 'Post report details';
    if(row.title||row.name||row.full_name)return row.title||row.name||row.full_name;
    const titles={community_posts:'Community post details',community_comments:'Community comment details',community_reports:'Community report details',admin_audit:'Administrative activity',event_withdrawal_requests:'Withdrawal request details',user_subscriptions:'Subscription details',subscription_payments:'Payment details',support_tickets:'Support ticket details',businesses:'Business listing details'};
    return titles[opts.module]||opts.title||'Record details';
  }
  function renderRecordDetails(row,opts={}){
    if(!row||typeof row!=='object')return empty('No details are available for this record.');
    const module=opts.module||'';
    const textModules=new Set(['posts','post_comments','post_reports','community_posts','community_comments','community_reports','support_tickets','support_messages','support_articles','businesses','events']);
    const textKeys=textModules.has(module)?['content','caption','description','body','message','notes','reason','report_reason','subject']:[];
    const headlineKey=textKeys.find(k=>row[k]&&String(row[k]).trim());
    const ignored=new Set(['id',...textKeys]);
    // Status is shown once in the heading, not repeated in the information cards.
    if(row.status!==undefined)ignored.add('status');
    const entries=Object.entries(row).filter(([k,v])=>!ignored.has(k)&&!HIDDEN_KEYS.test(k)&&v!==null&&v!==undefined&&v!=='');
    const ref=row.id||row.uuid||null;
    const memberId=row.user_id||row.profile_id||row.owner_id||null;
    const fieldCards=entries.map(([k,v])=>`<div class="friendly-detail-item"><span class="friendly-detail-label">${escapeHTML(humanLabel(k))}</span><span class="friendly-detail-value">${formatValue(k,v,row)}</span></div>`).join('');
    const contentLabel=module==='posts'?'What the member posted':module==='post_comments'?'Comment text':headlineKey?humanLabel(headlineKey):'';
    const contentBlock=headlineKey?`<div class="friendly-content-block"><div class="friendly-detail-label">${escapeHTML(contentLabel)}</div><div class="friendly-content-text">${escapeHTML(String(row[headlineKey]))}</div></div>`:'';
    const memberLink=memberId?`<a class="btn" href="members.html?member=${encodeURIComponent(String(memberId))}">Open member record</a>`:'';
    const statusBlock=row.status?`<div class="friendly-status"><span class="friendly-detail-label">Current status</span>${pill(row.status)}</div>`:'';
    return `<section class="friendly-record-details" aria-label="Record details">
      <div class="friendly-details-head">
        <div><span class="eyebrow">EASY-TO-READ INFORMATION</span><h3>${escapeHTML(detailTitle(row,opts))}</h3><p>This is the information saved for this record, shown in everyday language.</p></div>
        ${statusBlock}
      </div>
      ${contentBlock}
      <div class="friendly-detail-grid">${fieldCards||'<div class="muted">No additional information is available.</div>'}</div>
      <div class="friendly-detail-footer">
        ${ref?`<span><b>Record reference:</b> <code title="${escapeHTML(ref)}">${escapeHTML(shortReference(ref))}</code></span><button class="btn copy-reference" type="button" data-copy="${escapeHTML(ref)}">Copy reference</button>`:''}
        ${memberLink}
        <button class="btn close-record-details" type="button">Close details</button>
      </div>
    </section>`;
  }
  function pageHeading(title,description,kicker='LOVERS GH · ADMIN OPERATIONS'){return `<header class="page-heading"><div><div class="eyebrow">${escapeHTML(kicker)}</div><h1>${escapeHTML(title)}</h1><p>${escapeHTML(description)}</p></div><button class="btn" id="refreshPage" type="button"><i class="fa-solid fa-rotate"></i> Refresh</button></header>`;}
  function linkCard(href,icon,title,description){return `<a class="panel link-card" href="${escapeHTML(href)}"><div class="icon"><i class="${escapeHTML(icon)}"></i></div><h3>${escapeHTML(title)}</h3><p>${escapeHTML(description)}</p></a>`;}
  async function mountExplorer(config){
    const root=el('moduleWorkspace');if(!root)return;
    let tabs=(config.tables||[]).map(x=>Array.isArray(x)?{name:x[0],label:x[1]}:x);if(config.moderatorOnly)tabs=tabs.filter(x=>x.name==='message_reports');
    let current=config.default||tabs[0]?.name||'';let search='';let rows=[];
    root.innerHTML=`<div class="toolbar explorer-toolbar"><input class="search-input" id="moduleSearch" placeholder="Search ${escapeHTML(config.title)}"><button class="btn primary" id="moduleSearchBtn" type="button">Search</button><button class="btn" id="moduleReload" type="button">Refresh list</button><span class="muted" id="moduleCount"></span></div><div class="tabs" id="moduleTabs">${tabs.map(t=>`<button class="tab ${t.name===current?'active':''}" data-module="${escapeHTML(t.name)}" type="button">${escapeHTML(t.label||tableLabel(t.name))}</button>`).join('')}</div><div id="moduleTable">${empty('Choose a category to view its records.')}</div><div id="moduleDetail" aria-live="polite"></div><div class="helper">Personal information and private message content are restricted according to your administrator role. Technical database details are kept out of this view.</div>`;
    async function load(){search=el('moduleSearch').value.trim();const table=el('moduleTable');table.innerHTML='<div class="loading">Loading records…</div>';el('moduleCount').textContent='';el('moduleDetail').innerHTML='';try{const result=await AdminApp.rpc('admin_list_module_rows',{p_module:current,p_search:search,p_limit:100,p_offset:0});const available=!!result?.available;rows=Array.isArray(result?.rows)?result.rows:[];if(!available){table.innerHTML=errorBox(new Error(result?.message||'This information is not available in the database.'),'Data source');el('moduleCount').textContent='Not available';return;}el('moduleCount').textContent=`${number(result.total)} ${tableLabel(current)}`;const canStatus=['owner','super_admin','moderator'].includes(AdminApp.identity.role)&&!!config.statusOptions?.[current];const canReview=['post_reports','community_reports','message_reports'].includes(current)&&AdminApp.can('review_reports');table.innerHTML=renderTable(rows,{actions:(row)=>`<button class="btn row-detail" data-id="${escapeHTML(row.id??'')}" type="button">View details</button>${canStatus?` <button class="btn row-status" data-id="${escapeHTML(row.id??'')}" type="button">Change status</button>`:''}${canReview?` <button class="btn row-review" data-id="${escapeHTML(row.id??'')}" type="button">Record review</button>`:''}`});
      table.querySelectorAll('.row-detail').forEach(b=>b.addEventListener('click',()=>{const row=rows.find(r=>String(r.id??'')===b.dataset.id);el('moduleDetail').innerHTML=row?renderRecordDetails(row,{module:current,title:config.title}):'';el('moduleDetail').querySelector('.copy-reference')?.addEventListener('click',async ev=>{try{await navigator.clipboard.writeText(ev.currentTarget.dataset.copy);toast('Reference copied.','success');}catch(_){toast('Could not copy the reference in this browser.','error');}});el('moduleDetail').querySelector('.close-record-details')?.addEventListener('click',()=>{el('moduleDetail').innerHTML='';});el('moduleDetail').scrollIntoView({behavior:'smooth',block:'nearest'});}));
      table.querySelectorAll('.row-status').forEach(b=>b.addEventListener('click',async()=>{const row=rows.find(r=>String(r.id??'')===b.dataset.id);if(!row?.id){toast('This item cannot be updated because its reference is missing.','error');return;}const options=config.statusOptions[current]||[];const next=prompt(`Choose a new status: ${options.join(', ')}`,String(row.status||options[0]||''));if(next===null)return;if(!options.includes(next)){toast('Please choose one of the listed statuses.','error');return;}const reason=prompt('Why are you changing this status?','');if(reason===null)return;if(!reason.trim()){toast('Please enter a reason for the audit record.','error');return;}try{await AdminApp.rpc('admin_update_module_status',{p_module:current,p_record_id:String(row.id),p_status:next,p_reason:reason});toast('Status updated successfully.','success');await load();}catch(e){toast(e.message,'error');}}));
      table.querySelectorAll('.row-review').forEach(b=>b.addEventListener('click',async()=>{const decision=prompt('Choose a review result: actioned, dismissed, or follow_up','follow_up');if(!['actioned','dismissed','follow_up'].includes(decision))return;const notes=prompt('Add a short review note (optional):','')??'';try{await AdminApp.rpc('admin_resolve_report',{p_report_type:current,p_report_id:b.dataset.id,p_decision:decision,p_notes:notes});toast('Review saved. This records a decision; it does not automatically remove content.','success');await load();}catch(e){toast(e.message,'error');}}));
    }catch(e){table.innerHTML=errorBox(e,'Could not load records');el('moduleCount').textContent='Could not load';}}
    el('moduleTabs').addEventListener('click',e=>{const b=e.target.closest('[data-module]');if(!b)return;current=b.dataset.module;el('moduleTabs').querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));load();});el('moduleSearchBtn').addEventListener('click',load);el('moduleReload').addEventListener('click',load);el('moduleSearch').addEventListener('keydown',e=>{if(e.key==='Enter')load();});await load();
  }
  window.AdminUtils={escapeHTML,formatDate,number,initials,toast,errorBox,empty,pill,humanLabel,tableLabel,renderCell,renderTable,renderRecordDetails,pageHeading,linkCard,mountExplorer};
})();
