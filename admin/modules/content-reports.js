(function(){
  AdminApp.ready.then(async()=>{try{
const host=document.getElementById('moduleWorkspace');host.innerHTML=AdminUtils.pageHeading("Content & reports","Feed posts, media, comments, likes, reposts, saves and submitted reports.")+'<div id="moduleExplorer"></div>';document.getElementById('moduleWorkspace').id='moduleWorkspaceInner';const mount=document.createElement('div');mount.id='moduleWorkspace';document.querySelector('.content section').appendChild(mount);await AdminUtils.mountExplorer({"title": "Content & reports", "tables": [["posts", "Posts"], ["post_media", "Post media"], ["post_comments", "Comments"], ["post_likes", "Likes"], ["post_reposts", "Reposts"], ["post_saves", "Saved posts"], ["post_reports", "Post reports"]], "default": "posts", "statusOptions": {"posts": ["published", "draft"]}});
  }catch(e){const w=document.getElementById('moduleWorkspace');if(w)w.insertAdjacentHTML('beforeend',AdminUtils.errorBox(e,'Module initialisation'));console.error(e);}});
})();
