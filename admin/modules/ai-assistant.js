(function(){
  AdminApp.ready.then(async()=>{try{
const host=document.getElementById('moduleWorkspace');host.innerHTML=AdminUtils.pageHeading("AI assistant","Inspect AI usage metadata. Prompt and response contents are redacted. Usage controls and provider cost controls are not exposed by this project API.")+'<div id="moduleExplorer"></div>';document.getElementById('moduleWorkspace').id='moduleWorkspaceInner';const mount=document.createElement('div');mount.id='moduleWorkspace';document.querySelector('.content section').appendChild(mount);await AdminUtils.mountExplorer({"title": "AI assistant", "tables": [["ai_conversations", "AI conversations"], ["ai_messages", "AI message metadata"]], "default": "ai_conversations", "statusOptions": {}});
  }catch(e){const w=document.getElementById('moduleWorkspace');if(w)w.insertAdjacentHTML('beforeend',AdminUtils.errorBox(e,'Module initialisation'));console.error(e);}});
})();
