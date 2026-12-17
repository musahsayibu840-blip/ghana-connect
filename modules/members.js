(function(){
  AdminApp.ready.then(async()=>{try{
    const host=document.getElementById('moduleWorkspace');
    host.innerHTML = AdminUtils.pageHeading('Members','Search profiles, inspect verification and account status, and review potential duplicate contact numbers.')+
      '<div id="memberQuality" class="panel" style="margin-bottom:16px"><div class="loading">Checking member data quality and account security coverage…</div></div>'+
      '<div class="panel"><div class="toolbar"><input id="memberSearch" class="search-input" placeholder="Search members" autocomplete="off"><button class="btn primary" id="memberSearchBtn" type="button">Search</button><button class="btn" id="memberRefresh" type="button">Refresh</button><span id="memberCount" class="muted"></span></div><div id="memberRows" class="loading">Loading member directory…</div></div>'+
      '<div class="notice" style="margin-top:14px">Account restrictions are enforced on RLS-protected public tables by the active-account guard migration. Tables without RLS are listed separately in the security coverage report and must be reviewed before claiming complete enforcement. Auth bans also prevent future sign-ins; existing access tokens are blocked only where an RLS policy checks the account-status guard.</div>';

    const role = AdminApp.identity?.role || '';
    const memberFromLink = new URLSearchParams(location.search).get('member') || '';
    if (memberFromLink) document.getElementById('memberSearch').value = memberFromLink;
    const canReviewSensitive = ['owner','super_admin'].includes(role);
    const quality = document.getElementById('memberQuality');

    function esc(v){return AdminUtils.escapeHTML(v == null || v === '' ? '—' : String(v));}
    function date(v){if(!v)return '—';const d=new Date(v);return Number.isNaN(d.getTime())?'—':d.toLocaleString();}

    async function loadQuality(){
      if(!canReviewSensitive){quality.innerHTML='<h3>Member data quality</h3><p class="muted">Potential duplicate contact-number review and global account-guard coverage are restricted to owner and super administrator roles.</p>';return;}
      quality.innerHTML='<div class="loading">Checking for potential duplicate Ghana phone numbers…</div>';
      const results = await Promise.allSettled([
        AdminApp.rpc('admin_find_duplicate_member_phones'),
        AdminApp.rpc('admin_account_security_coverage')
      ]);
      const duplicates = results[0].status==='fulfilled' ? results[0].value : null;
      const coverage = results[1].status==='fulfilled' ? results[1].value : null;
      let html='<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><div><h3 style="margin:0 0 5px">Member data quality & account protection</h3><p class="muted" style="margin:0">Review possible shared phone numbers and verify where account restrictions are enforced.</p></div><span class="pill">Owner review</span></div>';

      if(results[0].status==='rejected'){
        html+='<div style="margin-top:14px">'+AdminUtils.errorBox(results[0].reason,'admin_find_duplicate_member_phones')+'</div>';
      } else if(!Array.isArray(duplicates)){
        html+='<div class="notice" style="margin-top:14px">Duplicate-phone check returned an unexpected response. No records were changed.</div>';
      } else if(!duplicates.length){
        html+='<div class="notice" style="margin-top:14px">No duplicate Ghana phone numbers were detected in the profiles table. This does not prove email addresses or identities are unique.</div>';
      } else {
        const count=duplicates.reduce((n,g)=>n+Number(g.member_count||0),0);
        html+=`<div class="notice" style="margin-top:14px"><strong>${duplicates.length} potential duplicate phone group(s)</strong> involving ${count} profile records. Matching numbers are a review signal, not proof of duplicate identity. Do not merge, delete, ban or contact anyone solely from this result.</div>`;
        html+='<div style="display:grid;gap:12px;margin-top:12px">'+duplicates.map(group=>{
          const members=Array.isArray(group.members)?group.members:[];
          return `<div style="border:1px solid var(--border);border-radius:12px;padding:14px;background:var(--panel2)"><div style="display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap"><strong>${esc(group.normalized_phone)}</strong><span class="pill urgent">${Number(group.member_count)||members.length} profiles</span></div><div style="display:grid;gap:9px;margin-top:12px">${members.map(m=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding-top:9px;border-top:1px solid var(--border)"><div><strong>${esc(m.full_name)}</strong><div class="muted" style="font-size:11px">${esc(m.email)} · stored: ${esc(m.phone)}</div><div class="muted" style="font-size:11px">Phone verification: ${m.phone_verified_at?'Verified':'Not verified / unavailable'} · Status: ${esc(m.account_status)} · Joined: ${esc(date(m.created_at))}</div></div><button class="btn duplicate-find" data-name="${esc(m.full_name||'')}" type="button">Find profile</button></div>`).join('')}</div></div>`;
        }).join('')+'</div>';
      }

      if(results[1].status==='rejected'){
        html+='<div style="margin-top:14px">'+AdminUtils.errorBox(results[1].reason,'admin_account_security_coverage')+'</div>';
      } else if(coverage && typeof coverage==='object'){
        const total=Number(coverage.rls_enabled_table_count||0), guarded=Number(coverage.guarded_rls_table_count||0);
        const missing=Array.isArray(coverage.rls_enabled_without_guard)?coverage.rls_enabled_without_guard:[];
        const noRls=Array.isArray(coverage.tables_without_rls)?coverage.tables_without_rls:[];
        const ok=total===guarded;
        html+=`<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><strong>RLS account-guard coverage</strong><span class="pill ${ok?'resolved':'urgent'}">${guarded} / ${total} RLS-enabled tables guarded</span></div><p class="muted" style="margin:7px 0 0">Checked ${esc(date(coverage.checked_at))}. The guard blocks authenticated users whose profile status is not active on tables where the guard policy is installed.</p>${missing.length?`<p class="error" style="margin:9px 0 0">RLS-enabled tables missing the guard: ${missing.map(esc).join(', ')}</p>`:''}${noRls.length?`<p class="error" style="margin:9px 0 0">Tables without RLS (not protected by this policy): ${noRls.map(esc).join(', ')}</p>`:''}${!missing.length&&!noRls.length?'<p class="success" style="margin:9px 0 0">All public base tables checked currently have RLS enabled and the account guard policy.</p>':''}</div>`;
      } else {
        html+='<div class="notice" style="margin-top:14px">Security coverage returned an invalid response.</div>';
      }
      quality.innerHTML=html;
      quality.querySelectorAll('.duplicate-find').forEach(button=>button.addEventListener('click',()=>{
        const search=document.getElementById('memberSearch');search.value=button.dataset.name||'';load();search.focus();
      }));
    }

    async function load(){
      const out=document.getElementById('memberRows');
      out.innerHTML='<div class="loading">Reading profiles through admin_list_members…</div>';
      try{
        const data=await AdminApp.rpc('admin_list_members',{p_search:document.getElementById('memberSearch').value.trim(),p_limit:200});
        if(!Array.isArray(data))throw new Error('admin_list_members returned an unexpected response.');
        document.getElementById('memberCount').textContent=`${data.length} returned (maximum 200)`;
        const cols=['full_name','email','phone','country','city','verification_status','account_status','created_at'];
        out.innerHTML=AdminUtils.renderTable(data,{columns:cols,actions:(m)=>AdminApp.can('manage_status')?`<button class="btn member-status" data-id="${AdminUtils.escapeHTML(m.id)}" data-name="${AdminUtils.escapeHTML(m.full_name||m.display_name||'this member')}" data-status="${AdminUtils.escapeHTML(m.account_status)}" type="button">Change status</button>`:'View only'});
        out.querySelectorAll('.member-status').forEach(b=>b.addEventListener('click',async()=>{
          const allowed=['active','suspended','banned','blocked'];
          const status=String(prompt(`Set account status for ${b.dataset.name}: active, suspended, banned, or blocked`,b.dataset.status||'active')||'').trim().toLowerCase();
          if(!allowed.includes(status))return;
          const reason=prompt('Reason for this status change (required):','');
          if(reason===null)return;
          if(!reason.trim()){AdminUtils.toast('A reason is required.','error');return;}
          if(!confirm(`Confirm changing ${b.dataset.name} to ${status}? This will update the profile status and synchronise the Supabase Auth ban.`))return;
          b.disabled=true;
          try{
            await AdminApp.rpc('admin_set_member_status',{p_user_id:b.dataset.id,p_status:status,p_reason:reason});
          }catch(e){
            b.disabled=false;AdminUtils.toast(`Profile status update failed: ${e.message}`,'error');return;
          }
          try{
            const sync=await AdminApp.api('sync-member-auth-ban',{userId:b.dataset.id,status});
            AdminUtils.toast(sync.note||'Profile status and Supabase Auth ban were updated.','success');
          }catch(e){
            AdminUtils.toast(`IMPORTANT: profile status was saved, but the Supabase Auth ban synchronisation failed: ${e.message}. Do not assume sign-in has been blocked; retry or inspect the admin-api logs.`, 'error');
          }
          await load();await loadQuality();
        }));
      }catch(e){
        out.innerHTML=AdminUtils.errorBox(e,'admin_list_members');
        document.getElementById('memberCount').textContent='Query failed';
      }
    }
    document.getElementById('memberSearchBtn').addEventListener('click',load);
    document.getElementById('memberRefresh').addEventListener('click',async()=>{await load();await loadQuality();});
    document.getElementById('memberSearch').addEventListener('keydown',e=>{if(e.key==='Enter')load();});
    await Promise.all([load(),loadQuality()]);
  }catch(e){const w=document.getElementById('moduleWorkspace');if(w)w.insertAdjacentHTML('beforeend',AdminUtils.errorBox(e,'Module initialisation'));console.error(e);}});
})();
