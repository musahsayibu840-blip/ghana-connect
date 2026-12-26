(function(){
  'use strict';
  AdminApp.ready.then(async()=>{try{
    const host=document.getElementById('moduleWorkspace');
    host.innerHTML=AdminUtils.pageHeading('Events & payouts','Manage event listings, tickets and organiser payout reviews. Reviewing a withdrawal does not transfer money.')+
      '<section class="panel"><div class="tabs" id="eventTabs">'+[['events','Events'],['event_tickets','Tickets'],['event_ticket_scans','Ticket scans'],['event_scanners','Scanner staff'],['event_withdrawal_requests','Withdrawal requests'],['event_organizer_payout_methods','Payout methods']].map(([k,v],i)=>`<button class="tab ${i===0?'active':''}" data-table="${k}" type="button">${v}</button>`).join('')+'</div><div class="toolbar"><input id="eventSearch" class="search-input" placeholder="Search the selected list"><button class="btn primary" id="eventSearchBtn">Search</button><button class="btn" id="eventReload">Refresh</button><span id="eventCount" class="muted"></span></div><div id="eventRows" class="loading">Loading event information…</div><div id="eventDetail"></div></section><div class="notice">Approving a withdrawal request is an administrative review only. It does not send money. Record the actual transfer through the approved payment process and keep its reference.</div>';
    let table='events';let rows=[];
    const esc=v=>AdminUtils.escapeHTML(String(v??''));
    const cedis=p=>'GH₵'+(Number(p)/100).toFixed(2);
    const act=(id,action,note='',ref=null)=>AdminApp.rpc('admin_update_event_withdrawal',{p_request_id:id,p_action:action,p_note:note,p_payment_reference:ref});

    // One dialog that asks for a required piece of text.
    async function askText(title,label){
      const picked=await AdminUtils.showChoiceDialog({title,description:label,label:'Action',current:'ok',options:[{value:'ok',label:title}],reason:true,reasonRequired:true,reasonLabel:label,confirmText:'Save'});
      return picked?String(picked.reason||'').trim():null;
    }

    function exportCsv(list){
      const cell=v=>{let t=String(v??'');if(/^[=+\-@]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
      const lines=[['Name','Mobile number','Network','Amount GHS','Request ID']].concat(list.map(r=>[r.name,r.number,r.network,(r.amount_pesewas/100).toFixed(2),r.id]));
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob(['\ufeff'+lines.map(l=>l.map(cell).join(',')).join('\r\n')],{type:'text/csv'}));
      link.download='payouts-'+new Date().toISOString().slice(0,10)+'.csv';
      link.click();URL.revokeObjectURL(link.href);
    }

    async function loadWithdrawals(out){
      const all=await AdminApp.rpc('admin_withdrawal_queue')||[];
      const term=document.getElementById('eventSearch').value.trim().toLowerCase();
      const list=all.filter(r=>!term||[r.name,r.number,r.network,r.status,r.reference].join(' ').toLowerCase().includes(term));
      document.getElementById('eventCount').textContent=`${list.length} records`;
      const mine=r=>r.organizer_id===AdminApp.identity.user.id;
      const button=(r,action,label,style='')=>`<button class="btn ${style}" data-act="${action}" data-id="${esc(r.id)}" type="button">${label}</button>`;
      const actions=r=>mine(r)?'<span class="muted">Your own request: another admin must handle it</span>':
        r.status==='pending'?button(r,'approve','Approve','primary')+' '+button(r,'reject','Reject','danger'):
        r.status==='approved'?button(r,'process','Start payment','primary')+' '+button(r,'reject','Reject','danger'):
        r.status==='processing'?button(r,'paid','Mark paid','primary'):esc(r.reference||'—');
      out.innerHTML=`<div class="toolbar"><button class="btn primary" data-bulk="approve" type="button">Approve selected</button><button class="btn" data-bulk="process" type="button">Start payment for selected</button><button class="btn" id="selectSafe" type="button">Select safe</button><button class="btn" id="exportPayouts" type="button">Export approved</button></div>
      <div style="overflow-x:auto"><table style="width:100%;text-align:left;border-spacing:10px"><thead><tr><th></th><th>Organiser payout</th><th>Amount</th><th>Status</th><th>Check</th><th>Actions</th></tr></thead><tbody>${list.map(r=>`<tr>
      <td>${['pending','approved'].includes(r.status)&&!mine(r)?`<input type="checkbox" class="pick" value="${esc(r.id)}" aria-label="Select request">`:''}</td>
      <td><b>${esc(r.name)}</b><br><small class="muted">${esc(r.network)} · ${esc(r.number)}<br>${esc(new Date(r.created_at).toLocaleString('en-GB'))}</small></td>
      <td>${cedis(r.amount_pesewas)}</td><td>${AdminUtils.pill(r.status)}</td>
      <td>${['paid','rejected','cancelled'].includes(r.status)?'—':r.flags.length?`<b>Review</b><br><small class="muted">${r.flags.map(esc).join('<br>')}</small>`:'<b>Safe</b>'}</td>
      <td>${actions(r)}</td></tr>`).join('')||'<tr><td colspan="6">No withdrawal requests.</td></tr>'}</tbody></table></div>`;

      const run=async job=>{try{await job();}catch(e){AdminUtils.toast(AdminUtils.userMessage(e),'error');}await load();};
      out.querySelectorAll('[data-act]').forEach(b=>b.addEventListener('click',async()=>{
        const r=list.find(x=>x.id===b.dataset.id),action=b.dataset.act;let note='',ref=null;
        if(action==='reject'){note=await askText('Reject request','Reason for rejecting');if(!note)return;}
        else if(action==='paid'){ref=await askText('Mark as paid','MoMo transaction ID');if(!ref)return;}
        else if(!await AdminUtils.showConfirmDialog({title:b.textContent+'?',description:`${cedis(r.amount_pesewas)} to ${r.name} (${r.number}). This does not send money.`,confirmText:'Confirm'}))return;
        b.disabled=true;
        await run(async()=>{await act(r.id,action,note,ref);AdminUtils.toast('Saved.','success');});
      }));
      out.querySelectorAll('[data-bulk]').forEach(b=>b.addEventListener('click',async()=>{
        const action=b.dataset.bulk,need=action==='approve'?'pending':'approved';
        const ids=[...out.querySelectorAll('.pick:checked')].map(x=>x.value);
        const chosen=list.filter(r=>ids.includes(r.id)&&r.status===need);
        if(!chosen.length)return AdminUtils.toast(`Select ${need} requests first.`,'error');
        const total=chosen.reduce((n,r)=>n+Number(r.amount_pesewas),0),flagged=chosen.filter(r=>r.flags.length).length;
        if(!await AdminUtils.showConfirmDialog({title:b.textContent+'?',description:`${chosen.length} request(s), ${cedis(total)} in total. ${flagged} marked Review.`,danger:flagged>0,confirmText:'Confirm'}))return;
        b.disabled=true;
        let failed=0;
        for(const r of chosen){try{await act(r.id,action);}catch(e){failed++;console.error(e);}}
        AdminUtils.toast(`${chosen.length-failed} saved, ${failed} failed.`,failed?'error':'success');
        await load();
      }));
      out.querySelector('#selectSafe').addEventListener('click',()=>out.querySelectorAll('.pick').forEach(x=>{x.checked=!list.find(r=>r.id===x.value).flags.length;}));
      out.querySelector('#exportPayouts').addEventListener('click',()=>{const ready=list.filter(r=>r.status==='approved');ready.length?exportCsv(ready):AdminUtils.toast('No approved requests to export.','error');});
    }

    async function load(){
      const out=document.getElementById('eventRows');out.innerHTML='<div class="loading">Loading records…</div>';document.getElementById('eventDetail').innerHTML='';
      try{
        if(table==='event_withdrawal_requests'&&AdminApp.can('manage_finance')){await loadWithdrawals(out);return;}
        const res=await AdminApp.rpc('admin_list_module_rows',{p_module:table,p_search:document.getElementById('eventSearch').value.trim(),p_limit:100,p_offset:0});
        if(!res.available){out.innerHTML=AdminUtils.errorBox(new Error(res.message||'This event information is not available.'),'Event information');return;}
        rows=res.rows||[];document.getElementById('eventCount').textContent=`${AdminUtils.number(res.total)} records`;
        const detailButton=`<button class="btn event-detail" data-id="__ID__" type="button">View details</button>`;
        if(table==='events'&&['owner','super_admin'].includes(AdminApp.identity.role)){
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
