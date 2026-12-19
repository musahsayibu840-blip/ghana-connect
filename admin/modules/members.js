(function(){
  'use strict';
  AdminApp.ready.then(async()=>{try{
    const host=document.getElementById('moduleWorkspace');
    host.innerHTML=AdminUtils.pageHeading('Members','Search member accounts, view understandable profile information and manage authorised account restrictions.')+
      '<section class="panel"><div class="toolbar"><input id="memberSearch" class="search-input" placeholder="Search by name, email, phone or location"><button class="btn primary" id="memberSearchBtn">Search</button><button class="btn" id="memberRefresh">Refresh</button><span id="memberCount" class="muted"></span></div><div id="memberRows" class="loading">Loading member directory…</div><div id="memberDetail"></div></section>'+
      '<div class="notice">Account status is selected from a list. Suspended, banned and blocked accounts require a reason and a confirmation. The system records who made the change.</div>';
    let members=[];
    function displayName(m){return m.full_name||m.display_name||m.email||'Member';}
    async function load(){
      const out=document.getElementById('memberRows');out.innerHTML='<div class="loading">Loading member information…</div>';document.getElementById('memberDetail').innerHTML='';
      try{
        members=await AdminApp.rpc('admin_list_members',{p_search:document.getElementById('memberSearch').value.trim(),p_limit:200});
        if(!Array.isArray(members))throw new Error('The member list returned an unexpected result.');
        document.getElementById('memberCount').textContent=`${members.length} members shown`;
        const cols=['full_name','email','phone','country','city','verification_status','account_status','created_at'];
        out.innerHTML=AdminUtils.renderTable(members,{columns:cols,actions:m=>`<button class="btn member-details" data-id="${AdminUtils.escapeHTML(m.id)}" type="button">View details</button>${AdminApp.can('manage_status')?` <button class="btn member-status" data-id="${AdminUtils.escapeHTML(m.id)}" type="button">Change status</button>`:''}`});
        out.querySelectorAll('.member-details').forEach(b=>b.addEventListener('click',()=>{
          const m=members.find(x=>String(x.id)===b.dataset.id);const panel=document.getElementById('memberDetail');
          panel.innerHTML=AdminUtils.renderRecordDetails(m,{title:displayName(m),memberName:displayName(m)});
          panel.querySelector('[data-copy-reference]')?.addEventListener('click',()=>AdminUtils.copy(m.id));
        }));
        out.querySelectorAll('.member-status').forEach(b=>b.addEventListener('click',async()=>{
          const member=members.find(x=>String(x.id)===b.dataset.id);if(!member)return;
          const selected=await AdminUtils.showChoiceDialog({title:'Change member account status',description:`Current status: ${String(member.account_status||'active').replaceAll('_',' ')}. Choose the new status. A reason is required for restrictions.`,label:'New account status',current:member.account_status||'active',options:[{value:'active',label:'Active — member can use the platform'},{value:'suspended',label:'Suspended — temporary restriction'},{value:'banned',label:'Banned — long-term sign-in restriction'},{value:'blocked',label:'Blocked — access restriction'}],reason:true,reasonRequired:true,reasonLabel:'Reason for this change',confirmText:'Save account status'});
          if(!selected)return;
          const confirmed=await AdminUtils.showConfirmDialog({title:'Confirm account status change',description:`Change ${displayName(member)} from ${member.account_status||'active'} to ${selected.value}? This action will be recorded in the admin history.`,danger:selected.value!=='active',confirmText:'Confirm change'});
          if(!confirmed)return;
          try{
            await AdminApp.rpc('admin_set_member_status',{p_user_id:member.id,p_status:selected.value,p_reason:selected.reason});
            try{
              const sync=await AdminApp.api('sync-member-auth-ban',{userId:member.id,status:selected.value});
              AdminUtils.toast(sync.note||'Member account status updated and sign-in access synchronised.','success');
            }catch(syncError){
              AdminUtils.toast(`The profile status was saved, but the sign-in restriction could not be synchronised. Open APIs & integrations and check admin-api. ${AdminUtils.userMessage(syncError)}`,'error');
            }
            await load();
          }catch(e){AdminUtils.toast(AdminUtils.userMessage(e),'error');}
        }));
      }catch(e){out.innerHTML=AdminUtils.errorBox(e,'Member directory');document.getElementById('memberCount').textContent='Unable to load';}
    }
    document.getElementById('memberSearchBtn').addEventListener('click',load);document.getElementById('memberRefresh').addEventListener('click',load);document.getElementById('memberSearch').addEventListener('keydown',e=>{if(e.key==='Enter')load();});await load();
  }catch(e){const w=document.getElementById('moduleWorkspace');if(w)w.insertAdjacentHTML('beforeend',AdminUtils.errorBox(e,'Member page'));console.error(e);}});
})();
