(function(){
 function apply(theme){const t=theme==='light'?'light':'dark';document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;try{localStorage.setItem('lgh_admin_theme',t);}catch(_){}const meta=document.getElementById('themeColorMeta');if(meta)meta.content=t==='light'?'#f3f5f8':'#08090b';const b=document.getElementById('themeToggle');if(b)b.innerHTML=`<i class="fa-solid fa-${t==='light'?'sun':'moon'}"></i> ${t==='light'?'Light':'Dark'}`;}
 function init(){let t='dark';try{t=localStorage.getItem('lgh_admin_theme')||'dark';}catch(_){}apply(t);document.getElementById('themeToggle')?.addEventListener('click',()=>apply(document.documentElement.dataset.theme==='light'?'dark':'light'));}
 window.AdminTheme={apply,init};
})();
