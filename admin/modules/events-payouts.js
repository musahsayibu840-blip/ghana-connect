(function(){
  'use strict';
  AdminApp.ready.then(async()=>{try{
    const host=document.getElementById('moduleWorkspace');
    host.innerHTML=AdminUtils.pageHeading('Events & payouts','Manage event listings, tickets and organiser payout reviews. Reviewing a withdrawal does not transfer money.')+
      '<section class="panel"><div class="tabs" id="eventTabs">'+[['events','Events'],['event_tickets','Tickets'],['event_ticket_scans','Ticket scans'],['event_scanners','Scanner staff'],['event_withdrawal_requests','Withdrawal requests'],['event_organizer_payout_methods','Payout methods']].map(([k,v],i)=>`<button class="tab ${i===0?'active':''}" data-table="${k}" type="button">${v}</button>`).join('')+'</div><div class="toolbar"><input id="eventSearch" class="search-input" placeholder="Search the selected list"><button class="btn primary" id="eventSearchBtn">Search</button><button class="btn" id="eventReload">Refresh</button><span id="eventCount" class="muted"></span></div><div id="eventRows" class="loading">Loading event information…</div><div id="eventDetail"></div></section><div class="notice">Approving a withdrawal request is an administrative review only. It does not send money. Record the actual transfer through the approved payment process and keep its reference.</div>';
    let table='events';let rows=[];
    async function load(){
      const out=document.getElementById('eventRows');out.innerHTML='<div class="loading">Loading records…</div>';document.getElementById('eventDetail').innerHTML='';
      try{
        const res=await AdminApp.rpc('admin_list_module_rows',{p_module:table,p_search:document.getElementById('eventSearch').value.trim(),p_limit:100,p_offset:0});
        if(!res.available){out.innerHTML=AdminUtils.errorBox(new Error(res.message||'This event information is not available.'),'Event information');return;}
        rows=res.rows||[];document.getElementById('eventCount').textContent=`${AdminUtils.number(res.total)} records`;
        const detailButton=`<button class="btn event-detail" data-id="__ID__" type="button">View details</button>`;
        if(table==='event_withdrawal_requests'&&AdminApp.can('manage_finance')){
          out.innerHTML=AdminUtils.renderTable(rows,{columns:['currency','amount_pesewas','payout_name_snapshot','payout_network_snapshot','status','created_at'],actions:r=>`${detailButton.replace('__ID__',AdminUtils.escapeHTML(r.id))} <button class="btn withdrawal-review" data-id="${AdminUtils.escapeHTML(r.id)}" type="button">Review request</button>`});
          out.querySelectorAll('.withdrawal-review').forEach(b=>b.addEventListener('click',async()=>{
            const picked=await AdminUtils.showChoiceDialog({title:'Review organiser withdrawal',description:'Choose the review outcome. Approval does not automatically transfer funds.',label:'Review outcome',current:'held',options:[{value:'approved',label:'Approve — ready for manual payment'},{value:'held',label:'Put on hold — needs more checks'},{value:'rejected',label:'Reject — do not pay'}],reason:true,reasonRequired:true,reasonLabel:'Review reason',confirmText:'Save review'});
            if(!picked)return;
            const ok=await AdminUtils.showConfirmDialog({title:'Confirm withdrawal review',description:`Save this request as ${picked.value}? No money will be transferred by this action.`,danger:picked.value==='rejected',confirmText:'Confirm review'});if(!ok)return;
            try{const result=await AdminApp.rpc('admin_review_event_withdrawal',{p_request_id:b.dataset.id,p_decision:picked.value,p_note:picked.reason});AdminUtils.toast(result.note||'Review saved. No transfer was made.','success');await load();}catch(e){AdminUtils.toast(AdminUtils.userMessage(e),'error');}
          }));
        }else if(table==='events'&&['owner','super_admin'].includes(AdminApp.identity.role)){
          out.innerHTML=AdminUtils.renderTable(rows,{actions:r=>`${detailButton.replace('__ID__',AdminUtils.escapeHTML(r.id))} <button class="btn event-status" data-id="${AdminUtils.escapeHTML(r.id)}" type="button">Change status</button>`});
          out.querySelectorAll('.event-status').forEach(b=>b.addEventListener('click',async()=>{
            const row=rows.find(x=>String(x.id)===b.dataset.id);
            const picked=await AdminUtils.showChoiceDialog({title:'Change event status',description:'Choose the correct status for this event.',label:'Event status',current:row?.status||'draft',options:[{value:'draft',label:'Draft — not published'},{value:'published',label:'Published — visible to members'},{value:'completed',label:'Completed'},{value:'cancelled',label:'Cancelled'}],reason:true,reasonRequired:true,reasonLabel:'Reason for this change',confirmText:'Save status'});
            if(!picked)return;try{await AdminApp.rpc('admin_update_module_status',{p_module:'events',p_record_id:b.dataset.id,p_status:picked.value,p_reason:picked.reason});AdminUtils.toast('Event status updated.','success');await load();}catch(e){AdminUtils.toast(AdminUtils.userMessage(e),'error');}
          }));
        }else{
          out.innerHTML=AdminUtils.renderTable(rows,{actions:r=>detailButton.replace('__ID__',AdminUtils.escapeHTML(r.id))});
        }
        out.querySelectorAll('.event-detail').forEach(b=>b.addEventListener('click',()=>{const row=rows.find(x=>String(x.id)===b.dataset.id);const detail=document.getElementById('eventDetail');detail.innerHTML=AdminUtils.renderRecordDetails(row,{title:table==='event_withdrawal_requests'?'Withdrawal request details':'Event record details'});detail.querySelector('[data-copy-reference]')?.addEventListener('click',()=>AdminUtils.copy(row.id));}));
      }catch(e){out.innerHTML=AdminUtils.errorBox(e,`Could not load ${table.replaceAll('_',' ')}`);document.getElementById('eventCount').textContent='Unable to load';}
    }
    document.getElementById('eventTabs').addEventListener('click',e=>{const b=e.target.closest('[data-table]');if(!b)return;table=b.dataset.table;document.querySelectorAll('#eventTabs .tab').forEach(x=>x.classList.toggle('active',x===b));load();});document.getElementById('eventSearchBtn').addEventListener('click',load);document.getElementById('eventReload').addEventListener('click',load);await load();
  }catch(e){const w=document.getElementById('moduleWorkspace');if(w)w.insertAdjacentHTML('beforeend',AdminUtils.errorBox(e,'Events and payouts'));console.error(e);}});
})();
