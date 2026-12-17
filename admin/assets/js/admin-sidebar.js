(function(){
 async function mount(){const host=document.getElementById('sidebarMount');if(!host)return;const res=await fetch('sidebar.html',{cache:'no-store'});if(!res.ok)throw new Error(`sidebar.html could not load (${res.status}). Serve the project through localhost or HTTPS.`);host.innerHTML=await res.text();const id=window.AdminApp.identity||{};const email=id.user?.email||'Administrator';const avatar=AdminUtils.initials(email);const a=document.getElementById('sidebarAvatar');if(a)a.textContent=avatar;const em=document.getElementById('sidebarAdminEmail');if(em)em.textContent=email;const r=document.getElementById('sidebarAdminRole');if(r)r.textContent=(id.role||'admin').replaceAll('_',' ');
   const page=document.body.dataset.page;host.querySelectorAll('[data-page]').forEach(link=>{const allowed=AdminApp.canOpen(link.dataset.page);link.hidden=!allowed;link.classList.toggle('active',link.dataset.page===page);if(!allowed)link.setAttribute('aria-hidden','true');});
   document.getElementById('sidebarLogout')?.addEventListener('click',AdminApp.signOut);document.getElementById('sidebarOverlay')?.addEventListener('click',close);document.getElementById('menuToggle')?.addEventListener('click',()=>{const opened=document.getElementById('adminSidebar')?.classList.toggle('open')||false;document.getElementById('sidebarOverlay')?.classList.toggle('show',opened);});
 }
 function close(){document.getElementById('adminSidebar')?.classList.remove('open');document.getElementById('sidebarOverlay')?.classList.remove('show');}
 window.AdminSidebar={mount,close};
})();
