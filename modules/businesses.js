(function(){
  AdminApp.ready.then(async()=>{try{
const host=document.getElementById('moduleWorkspace');host.innerHTML=AdminUtils.pageHeading("Businesses","Review business listings and permitted listing statuses.")+'<div id="moduleExplorer"></div>';document.getElementById('moduleWorkspace').id='moduleWorkspaceInner';const mount=document.createElement('div');mount.id='moduleWorkspace';document.querySelector('.content section').appendChild(mount);await AdminUtils.mountExplorer({"title": "Businesses", "tables": [["businesses", "Business profiles"]], "default": "businesses", "statusOptions": {"businesses": ["pending", "approved", "rejected"]}});
  }catch(e){const w=document.getElementById('moduleWorkspace');if(w)w.insertAdjacentHTML('beforeend',AdminUtils.errorBox(e,'Module initialisation'));console.error(e);}});
})();
