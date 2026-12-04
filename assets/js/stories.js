/* LOVERS GH Stories — uses the dashboard's existing Supabase client/session. */
(function () {
  "use strict";
  const BUCKET = "story-media";
  const MAX_BYTES = 50 * 1024 * 1024;
  const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"]);
  const EMOJIS = ["❤️", "😂", "😍", "🔥", "👏", "😮", "😢", "👍"];
  const COLORS = ["#202a44", "#6b294e", "#285c56", "#7a4a24", "#3c356e", "#17191f", "#f2d6a0"];
  let db, user, ownProfile, groups = [], currentGroup = [], groupIndex = 0, storyIndex = 0;
  let selectedFile = null, previewUrl = "", activeTimer = null, startedAt = 0, duration = 6000, paused = false;
  let profiles = new Map(), photos = new Map(), seen = new Set(), viewerStory = null;
  const el = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const initials = name => (String(name || "M").trim().split(/\s+/).slice(0,2).map(x=>x[0]||"").join("").toUpperCase());
  function toast(message, error=false) { const n=document.createElement("div"); n.className="story-toast"+(error?" error":""); n.textContent=message; document.body.appendChild(n); setTimeout(()=>n.remove(),3200); }
  function nameFor(id) { return profiles.get(id)?.full_name || profiles.get(id)?.display_name || (id===user.id ? ownProfile?.full_name : "LOVERS GH member") || "LOVERS GH member"; }
  function avatarFor(id) { return photos.get(id) || ""; }
  function avatarMarkup(id, cls="") { const src=avatarFor(id), name=nameFor(id); return `<span class="${cls}">${src?`<img src="${esc(src)}" alt="">`:esc(initials(name))}</span>`; }
  async function resolvePhotos(ids) {
    const unique=[...new Set(ids)].filter(Boolean).filter(id=>!photos.has(id));
    if(!unique.length)return;
    const {data,error}=await db.from("profile_photos").select("user_id,storage_path,position,created_at").in("user_id",unique).order("position",{ascending:true}).order("created_at",{ascending:true});
    if(error) { console.warn("Stories profile photos:",error.message); unique.forEach(id=>photos.set(id,"")); return; }
    const preferred=new Map();
    for(const row of data||[]) if(row.storage_path && (!preferred.has(row.user_id) || Number(row.position)===1)) preferred.set(row.user_id,row.storage_path);
    await Promise.all(unique.map(async id=>{ const path=preferred.get(id); if(!path){photos.set(id,"");return;} const r=await db.storage.from("profile-photos").createSignedUrl(path,3600); photos.set(id,r.error?"":(r.data?.signedUrl||"")); }));
  }
  async function loadProfiles(ids) {
    const missing=[...new Set(ids)].filter(id=>id&&!profiles.has(id)); if(!missing.length)return;
    const {data,error}=await db.from("profiles").select("id,full_name").in("id",missing);
    if(error) console.warn("Stories profile names:",error.message);
    (data||[]).forEach(p=>profiles.set(p.id,p));
    missing.forEach(id=>{if(!profiles.has(id))profiles.set(id,{id,full_name:id===user.id?(ownProfile?.full_name||"You"):"LOVERS GH member"});});
    await resolvePhotos(missing);
  }
  function activeRows(rows) { const now=Date.now(); return (rows||[]).filter(s=>s.expires_at && new Date(s.expires_at).getTime()>now); }
  async function loadStories() {
    const {data,error}=await db.from("user_stories").select("id,user_id,story_type,content,caption,media_path,background_color,text_color,created_at,expires_at,audience_type").gt("expires_at",new Date().toISOString()).order("created_at",{ascending:true}).limit(250);
    if(error) throw error;
    const rows=activeRows(data);
    const ids=[...new Set(rows.map(s=>s.user_id))];
    await loadProfiles([user.id,...ids]);
    const {data:views,error:viewError}=await db.from("user_story_views").select("story_id").eq("viewer_id",user.id).in("story_id",rows.map(s=>s.id).length?rows.map(s=>s.id):["00000000-0000-0000-0000-000000000000"]);
    if(viewError) console.warn("Story read-state unavailable:",viewError.message);
    seen=new Set((views||[]).map(v=>v.story_id));
    const byUser=new Map(); rows.forEach(s=>{if(!byUser.has(s.user_id))byUser.set(s.user_id,[]);byUser.get(s.user_id).push(s);});
    groups=[...byUser.entries()].map(([userId,stories])=>({userId,stories,unseen:stories.some(s=>!seen.has(s.id))}));
    groups.sort((a,b)=>a.userId===user.id?-1:b.userId===user.id?1:(a.unseen===b.unseen?new Date(b.stories.at(-1).created_at)-new Date(a.stories.at(-1).created_at):(a.unseen?-1:1)));
    renderStrip();
  }
  function renderStrip() {
    const strip=el("storiesStrip"); if(!strip)return;
    const mine=groups.find(g=>g.userId===user.id);
    const others=groups.filter(g=>g.userId!==user.id);
    let html=`<button class="story-person" type="button" data-story-me><span class="story-ring me"><span class="story-avatar">${avatarFor(user.id)?`<img src="${esc(avatarFor(user.id))}" alt="">`:esc(initials(nameFor(user.id)))}</span><span class="story-plus"><i class="fa-solid fa-plus"></i></span></span><span class="story-person-name">My status</span></button>`;
    html+=others.map(g=>`<button class="story-person" type="button" data-story-user="${esc(g.userId)}"><span class="story-ring ${g.unseen?"":"viewed"}"><span class="story-avatar">${avatarFor(g.userId)?`<img src="${esc(avatarFor(g.userId))}" alt="">`:esc(initials(nameFor(g.userId)))}</span></span><span class="story-person-name">${esc(nameFor(g.userId).split(/\s+/)[0])}</span></button>`).join("");
    if(!others.length)html+=`<span class="story-muted">No other active statuses yet. Share the first update.</span>`;
    strip.innerHTML=html;
    strip.querySelector("[data-story-me]").addEventListener("click",()=>mine?openGroup(user.id):openComposer());
    strip.querySelectorAll("[data-story-user]").forEach(b=>b.addEventListener("click",()=>openGroup(b.dataset.storyUser)));
  }
  function installMarkup() {
    const section=document.createElement("section"); section.className="stories-panel"; section.innerHTML=`<div class="stories-heading"><div><h2>Stories & status</h2><p>Share a moment. Stay connected.</p></div><button type="button" id="storyCreateButton"><i class="fa-solid fa-plus"></i> Add status</button></div><div class="stories-strip" id="storiesStrip"><span class="story-muted">Loading statuses…</span></div>`;
    const composer=document.querySelector(".main-column .composer"); if(composer)composer.before(section);
    const overlay=document.createElement("div"); overlay.className="story-overlay"; overlay.id="storyComposerOverlay"; overlay.setAttribute("aria-hidden","true"); overlay.innerHTML=`<section class="story-composer" role="dialog" aria-modal="true" aria-labelledby="storyComposerTitle"><div class="story-modal-head"><h2 id="storyComposerTitle">Create a status</h2><button class="story-close" type="button" data-close-composer aria-label="Close">✕</button></div><div class="story-tabs"><button class="story-tab active" data-mode="text" type="button">Text</button><button class="story-tab" data-mode="image" type="button">Photo</button><button class="story-tab" data-mode="video" type="button">Video</button></div><div id="storyTextMode"><div class="story-field"><label for="storyText">Your update</label><textarea id="storyText" maxlength="2000" placeholder="What's happening? Add a thought or moment…"></textarea><div class="story-counter"><span id="storyTextCount">0</span>/2000</div></div><div class="story-field"><label>Background</label><div class="story-colors" id="storyColors"></div></div><div class="story-field"><label>Text colour</label><div class="story-colors" id="storyTextColors"></div></div><div class="story-preview" id="storyTextPreview"><div class="story-preview-text">Your status preview</div></div></div><div id="storyMediaMode" hidden><div class="story-field"><label for="storyFile">Choose photo or video (maximum 50 MB)</label><input id="storyFile" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"></div><div class="story-preview" id="storyMediaPreview"><span class="story-muted">Your media preview will appear here.</span></div><div class="story-field"><label for="storyCaption">Caption (optional)</label><input id="storyCaption" type="text" maxlength="1000" placeholder="Add a caption…"></div></div><div class="story-field"><label for="storyAudienceType">Who can view this status?</label><select id="storyAudienceType"><option value="public">Public — signed-in members</option><option value="selected">Selected people</option><option value="private">Only me</option></select></div><div class="story-field" id="storyAudienceWrap" hidden><label>Select people</label><div class="story-audience" id="storyAudienceList"><span class="story-muted">Loading discoverable members…</span></div></div><div class="story-error" id="storyComposerError" role="alert"></div><button class="story-submit" id="publishStory" type="button">Publish status</button></section>`;
    document.body.appendChild(overlay);
    const viewer=document.createElement("div"); viewer.className="story-overlay"; viewer.id="storyViewerOverlay"; viewer.setAttribute("aria-hidden","true"); viewer.innerHTML=`<section class="story-viewer" role="dialog" aria-modal="true" aria-label="Story viewer"><div class="story-progress" id="storyProgress"></div><div class="story-view-head"><span id="storyHeadAvatar" class="story-head-avatar"></span><div><div class="story-view-name" id="storyHeadName"></div><div class="story-view-time" id="storyHeadTime"></div></div><span class="story-view-spacer"></span><button id="storyViewersButton" type="button" title="Viewers" hidden>◉</button><button id="storyDeleteButton" type="button" title="Delete status" hidden>⋯</button><button type="button" data-close-viewer aria-label="Close">✕</button></div><div class="story-stage" id="storyStage"><button class="story-hit prev" id="storyPrev" aria-label="Previous status"></button><button class="story-hit next" id="storyNext" aria-label="Next status"></button></div><div class="story-view-actions" id="storyActions"><div class="story-reaction-list" id="storyReactionList"></div><input class="story-reply" id="storyReplyInput" maxlength="1000" placeholder="Reply to this status…"><button class="story-send" id="storyReplySend" aria-label="Send reply">➤</button></div><div class="story-owner-tools" id="storyOwnerTools" hidden><span id="storyViewerCount">0 views</span><button id="storyViewerListButton" type="button">See viewers</button><button id="storyRepliesButton" type="button">See replies</button></div></section>`;
    document.body.appendChild(viewer);
    el("storyCreateButton").addEventListener("click",openComposer);
    overlay.querySelector("[data-close-composer]").addEventListener("click",closeComposer);
    overlay.addEventListener("click",e=>{if(e.target===overlay)closeComposer();});
    viewer.querySelector("[data-close-viewer]").addEventListener("click",closeViewer);
    viewer.addEventListener("click",e=>{if(e.target===viewer)closeViewer();});
    document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeComposer();closeViewer();} if(el("storyViewerOverlay")?.classList.contains("open")&&e.key==="ArrowRight")nextStory(); if(el("storyViewerOverlay")?.classList.contains("open")&&e.key==="ArrowLeft")prevStory();});
    el("storyColors").innerHTML=COLORS.map((c,i)=>`<button type="button" class="story-color" data-color="${c}" style="background:${c}" aria-label="Background ${i+1}"></button>`).join("");
    el("storyColors").querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>{el("storyTextPreview").style.background=b.dataset.color;el("storyTextPreview").dataset.color=b.dataset.color;}));
    const textColors=["#ffffff","#fff0c2","#f8b4d9","#b7e4ff","#b9fbc0","#111827"];el("storyTextColors").innerHTML=textColors.map((c,i)=>`<button type="button" class="story-color" data-text-color="${c}" style="background:${c}" aria-label="Text colour ${i+1}"></button>`).join("");el("storyTextColors").querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>{el("storyTextPreview").style.color=b.dataset.textColor;el("storyTextPreview").dataset.textColor=b.dataset.textColor;}));
    overlay.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>setMode(b.dataset.mode)));
    el("storyText").addEventListener("input",()=>{el("storyTextCount").textContent=el("storyText").value.length;el("storyTextPreview").querySelector(".story-preview-text").textContent=el("storyText").value||"Your status preview";});
    el("storyFile").addEventListener("change",previewFile);
    el("storyAudienceType").addEventListener("change",()=>{el("storyAudienceWrap").hidden=el("storyAudienceType").value!=="selected";});
    el("publishStory").addEventListener("click",publishStory);
    el("storyPrev").addEventListener("click",prevStory);el("storyNext").addEventListener("click",nextStory);
    el("storyReplySend").addEventListener("click",sendReply);el("storyReplyInput").addEventListener("focus",pauseTimer);el("storyReplyInput").addEventListener("blur",resumeTimer);el("storyReplyInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();sendReply();}});
    el("storyDeleteButton").addEventListener("click",deleteCurrentStory);el("storyViewersButton").addEventListener("click",showViewers);el("storyViewerListButton").addEventListener("click",showViewers);el("storyRepliesButton").addEventListener("click",showReplies);
    el("storyReactionList").innerHTML=EMOJIS.map(e=>`<button type="button" data-reaction="${e}" aria-label="React ${e}">${e}</button>`).join("");el("storyReactionList").querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>react(b.dataset.reaction)));
    el("storyStage").addEventListener("click",e=>{if(swiped){swiped=false;return;}if(e.target.closest("button,video,.story-caption"))return;const r=el("storyStage").getBoundingClientRect();if(e.clientX<r.left+r.width*.32)prevStory();else if(e.clientX>r.left+r.width*.68)nextStory();});
    let swipeStartX=0,swipeStartY=0,swiped=false;el("storyStage").addEventListener("pointerdown",e=>{swipeStartX=e.clientX;swipeStartY=e.clientY;swiped=false;pauseTimer();});el("storyStage").addEventListener("pointerup",e=>{const dx=e.clientX-swipeStartX,dy=e.clientY-swipeStartY;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)){swiped=true;dx<0?nextStory():prevStory();}else resumeTimer();});document.addEventListener("visibilitychange",()=>document.hidden?pauseTimer():resumeTimer());
  }
  function setMode(mode){document.querySelectorAll(".story-tab").forEach(b=>b.classList.toggle("active",b.dataset.mode===mode));el("storyTextMode").hidden=mode!=="text";el("storyMediaMode").hidden=mode==="text";el("storyFile").accept=mode==="image"?"image/jpeg,image/png,image/webp,image/gif":"video/mp4,video/webm,video/quicktime";el("storyFile").value="";selectedFile=null;clearPreview();el("storyComposerError").textContent="";el("publishStory").dataset.mode=mode;}
  function clearPreview(){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl="";el("storyMediaPreview").innerHTML='<span class="story-muted">Your media preview will appear here.</span>';}
  function previewFile(){clearPreview();const file=el("storyFile").files?.[0];if(!file)return;const mode=document.querySelector(".story-tab.active")?.dataset.mode;if(!ALLOWED.has(file.type)||!file.type.startsWith(mode==="image"?"image/":"video/")){el("storyComposerError").textContent="That file type is not supported for this status.";el("storyFile").value="";return;}if(file.size>MAX_BYTES){el("storyComposerError").textContent="This file is larger than the 50 MB limit.";el("storyFile").value="";return;}selectedFile=file;previewUrl=URL.createObjectURL(file);el("storyMediaPreview").innerHTML=mode==="image"?`<img src="${previewUrl}" alt="Status preview">`:`<video src="${previewUrl}" controls playsinline></video>`;el("storyComposerError").textContent="";}
  async function loadAudience(){const box=el("storyAudienceList");box.innerHTML='<span class="story-muted">Loading people…</span>';const {data,error}=await db.from("public_profiles").select("user_id,display_name").eq("discoverable",true).neq("user_id",user.id).order("display_name",{ascending:true}).limit(100);if(error){box.innerHTML='<span class="story-muted">Could not load people. Try again later.</span>';console.warn("Story audience list:",error.message);return;}const rows=data||[];await loadProfiles(rows.map(x=>x.user_id));box.innerHTML=rows.length?rows.map(p=>`<label><input type="checkbox" value="${esc(p.user_id)}">${avatarMarkup(p.user_id)}<span>${esc(p.display_name||nameFor(p.user_id))}</span></label>`).join(""):'<span class="story-muted">No discoverable members are available to select.</span>';}
  function openComposer(){setMode("text");el("storyText").value="";el("storyTextCount").textContent="0";el("storyTextPreview").querySelector(".story-preview-text").textContent="Your status preview";el("storyCaption").value="";el("storyAudienceType").value="public";el("storyAudienceWrap").hidden=true;el("storyComposerError").textContent="";el("publishStory").disabled=false;el("publishStory").textContent="Publish status";el("storyComposerOverlay").classList.add("open");el("storyComposerOverlay").setAttribute("aria-hidden","false");loadAudience();}
  function closeComposer(){el("storyComposerOverlay")?.classList.remove("open");el("storyComposerOverlay")?.setAttribute("aria-hidden","true");clearPreview();}
  


async function publishStory() {
  const button = el("publishStory");
  const mode = button.dataset.mode || "text";
  const audience = el("storyAudienceType").value;
  const text = el("storyText").value.trim();
  const caption = el("storyCaption").value.trim();
  const selected = [
    ...el("storyAudienceList").querySelectorAll("input:checked")
  ].map(x => x.value);
  const file = selectedFile;
  const error = el("storyComposerError");

  error.textContent = "";

  if (mode === "text" && !text) {
    error.textContent = "Write something before publishing.";
    return;
  }

  if (mode !== "text" &&
      (!file || !ALLOWED.has(file.type) || file.size > MAX_BYTES)) {
    error.textContent = "Choose a supported media file under 50 MB.";
    return;
  }

  if (audience === "selected" && !selected.length) {
    error.textContent = "Select at least one person, or choose another audience.";
    return;
  }

  if (!db) {
    error.textContent = "Stories are not connected. Refresh the page and try again.";
    return;
  }

  button.disabled = true;
  button.textContent = "Publishing…";

  let id = null;
  let path = null;
  let authenticatedId = null;
  let storyInserted = false;
  let audienceInserted = false;
  let uploadCompleted = false;

  try {
    // Verify the current authenticated Supabase user.
    const { data: authData, error: authError } = await db.auth.getUser();

    if (authError) throw authError;

    authenticatedId = authData?.user?.id || null;

    if (!authenticatedId) {
      throw new Error(
        "Your login session has expired. Please sign in again."
      );
    }

    if (user?.id && user.id !== authenticatedId) {
      console.warn("Stories authentication identity changed.", {
        previousUserId: user.id,
        authenticatedUserId: authenticatedId
      });
    }

    // Use the identity returned by this same Supabase client.
    user = authData.user;

    id = crypto.randomUUID();

    const ext = mode === "text"
      ? null
      : (file.name.split(".").pop() || "bin")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");

    path = file
      ? `${authenticatedId}/${id}/${id}.${ext}`
      : null;

    const row = {
      id,
      user_id: authenticatedId,
      story_type: mode,
      content: mode === "text" ? text : null,
      caption: mode === "text" ? null : (caption || null),
      media_path: path,
      background_color: mode === "text"
        ? (el("storyTextPreview").dataset.color || "#202a44")
        : null,
      text_color: mode === "text"
        ? (el("storyTextPreview").dataset.textColor || "#ffffff")
        : null,
      audience_type: audience
    };

    // Verify the identity being sent in the INSERT.
    if (!row.user_id || row.user_id !== authenticatedId) {
      throw new Error(
        "Your account identity could not be verified. Please sign in again."
      );
    }

    console.info("LOVERS GH story INSERT diagnostics", {
      authenticatedUserId: authenticatedId,
      insertedUserId: row.user_id,
      identityMatches: row.user_id === authenticatedId,
      storyType: mode,
      audienceType: audience,
      hasMedia: Boolean(file)
    });

    /*
     * IMPORTANT:
     * Do not use .select() here.
     * The INSERT policy and SELECT policy are separate.
     * Requesting the inserted row could invoke the SELECT policy.
     */
    const created = await db
      .from("user_stories")
      .insert(row);

    if (created.error) {
      console.error("user_stories INSERT rejected:", {
        message: created.error.message,
        code: created.error.code,
        details: created.error.details,
        hint: created.error.hint,
        authenticatedUserId: authenticatedId,
        insertedUserId: row.user_id
      });

      throw created.error;
    }

    storyInserted = true;

    // Add selected audience members when required.
    if (audience === "selected") {
      const audienceRows = selected.map(user_id => ({
        story_id: id,
        user_id
      }));

      const result = await db
        .from("user_story_audience")
        .insert(audienceRows);

      if (result.error) throw result.error;

      audienceInserted = true;
    }

    // Upload media after the story record has been accepted.
    if (file) {
      const uploaded = await db.storage
        .from(BUCKET)
        .upload(path, file, {
          contentType: file.type,
          upsert: false,
          cacheControl: "3600"
        });

      if (uploaded.error) {
        console.error("Story media upload failed:", {
          message: uploaded.error.message,
          path,
          bucket: BUCKET
        });

        throw uploaded.error;
      }

      uploadCompleted = true;
    }

    toast("Your status has been published.");

    closeComposer();

    await loadStories();

  } catch (e) {
    console.error("LOVERS GH publish status failure:", {
      message: e?.message,
      code: e?.code,
      details: e?.details,
      hint: e?.hint,
      authenticatedUserId: authenticatedId,
      attemptedUserId: authenticatedId,
      storyId: id,
      storyInserted,
      audienceInserted,
      uploadCompleted
    }, e);

    // Clean up uploaded media if a later step fails.
    if (path && uploadCompleted) {
      try {
        const removed = await db.storage
          .from(BUCKET)
          .remove([path]);

        if (removed.error) {
          console.warn("Story media cleanup failed:", removed.error.message);
        }
      } catch (cleanupError) {
        console.warn("Story media cleanup error:", cleanupError);
      }
    }

    // Remove the story record if a later publishing step failed.
    if (storyInserted && id && authenticatedId) {
      try {
        const removedStory = await db
          .from("user_stories")
          .delete()
          .eq("id", id)
          .eq("user_id", authenticatedId);

        if (removedStory.error) {
          console.error(
            "Could not clean up incomplete story:",
            removedStory.error
          );
        }
      } catch (cleanupError) {
        console.error("Story cleanup error:", cleanupError);
      }
    }

    if (e?.code === "42501" ||
        /row-level security/i.test(e?.message || "")) {
      error.textContent =
        "Supabase rejected this status because of a database security policy. " +
        "Your status was not published. Please contact support or check the story INSERT policy.";
    } else {
      error.textContent =
        e?.message || "We could not publish this status. Please try again.";
    }

    toast("Status was not published.", true);

  } finally {
    button.disabled = false;
    button.textContent = "Publish status";
  }
}

  async function signedMedia(story){if(!story.media_path)return "";const remaining=Math.floor((new Date(story.expires_at).getTime()-Date.now())/1000);if(remaining<=0)throw new Error("This status has expired.");const {data,error}=await db.storage.from(BUCKET).createSignedUrl(story.media_path,Math.max(30,Math.min(3600,remaining)));if(error)throw error;return data.signedUrl;}
  async function openGroup(userId){const g=groups.find(x=>x.userId===userId);if(!g)return;currentGroup=g.stories;groupIndex=groups.indexOf(g);storyIndex=0;el("storyViewerOverlay").classList.add("open");el("storyViewerOverlay").setAttribute("aria-hidden","false");await showStory();}
  function clearTimer(){if(activeTimer){clearTimeout(activeTimer);activeTimer=null;}}
  function pauseTimer(){if(!activeTimer||paused)return;paused=true;clearTimer();}
  function resumeTimer(){if(!paused||!viewerStory)return;paused=false;startTimer(Math.max(1200,duration-(Date.now()-startedAt)));}
  function startTimer(ms){clearTimer();duration=ms;startedAt=Date.now();activeTimer=setTimeout(nextStory,ms);const bar=el("storyProgress").children[storyIndex];if(bar){bar.firstElementChild.style.transition=`width ${ms}ms linear`;requestAnimationFrame(()=>bar.firstElementChild.style.width="100%");}}
  async function showStory(){clearTimer();paused=false;const story=currentGroup[storyIndex];if(!story){closeViewer();return;}if(new Date(story.expires_at).getTime()<=Date.now()){nextStory();return;}viewerStory=story;const isOwner=story.user_id===user.id;el("storyHeadName").textContent=nameFor(story.user_id);el("storyHeadTime").textContent=new Date(story.created_at).toLocaleString();el("storyHeadAvatar").innerHTML=avatarFor(story.user_id)?`<img src="${esc(avatarFor(story.user_id))}" alt="">`:esc(initials(nameFor(story.user_id)));el("storyDeleteButton").hidden=!isOwner;el("storyViewersButton").hidden=!isOwner;el("storyOwnerTools").hidden=!isOwner;el("storyActions").hidden=isOwner;el("storyViewerCount").textContent="Loading views…";
    el("storyProgress").innerHTML=currentGroup.map((s,i)=>`<span><i style="width:${i<storyIndex?"100%":"0"}"></i></span>`).join("");const stage=el("storyStage");stage.querySelectorAll(".story-content").forEach(n=>n.remove());const content=document.createElement("div");content.className="story-content";content.style.cssText="position:absolute;inset:0;display:grid;place-items:center;background:"+(story.background_color||"#10141b")+";color:"+(story.text_color||"#fff");
    if(story.story_type==="text"){content.innerHTML=`<div class="story-stage-text">${esc(story.content)}</div>`;duration=Math.max(5000,Math.min(12000,(story.content||"").length*65));}
    else{try{const url=await signedMedia(story);if(story.story_type==="video"){const v=document.createElement("video");v.src=url;v.controls=true;v.playsInline=true;v.preload="metadata";content.appendChild(v);v.addEventListener("loadedmetadata",()=>{duration=Math.max(1000,(v.duration||10)*1000);if(!v.paused&&!activeTimer)startTimer(duration);});v.addEventListener("play",()=>{if(paused)resumeTimer();else if(!activeTimer)startTimer(duration);});v.addEventListener("pause",pauseTimer);v.addEventListener("ended",nextStory);duration=15000;v.play().catch(()=>{});}else{const img=document.createElement("img");img.src=url;img.alt="Status media";content.appendChild(img);duration=7000;}}catch(e){content.textContent="This status media is unavailable.";duration=4000;}}
    if(story.caption){const cap=document.createElement("div");cap.className="story-caption";cap.textContent=story.caption;content.appendChild(cap);}stage.appendChild(content);
    if(!isOwner){const view=await db.from("user_story_views").insert({story_id:story.id,viewer_id:user.id});if(view.error&&view.error.code!=="23505")console.warn("Story view could not be recorded:",view.error.message);seen.add(story.id);}else{const q=await db.from("user_story_views").select("id",{count:"exact",head:true}).eq("story_id",story.id);if(!q.error)el("storyViewerCount").textContent=`${q.count||0} views`;}
    if(story.story_type!=="video")startTimer(duration);loadReactions();
  }
  async function loadReactions(){if(!viewerStory)return;const {data,error}=await db.from("user_story_reactions").select("user_id,reaction").eq("story_id",viewerStory.id);if(error){console.warn("Story reactions:",error.message);return;}const counts=new Map();let mine="";(data||[]).forEach(r=>{counts.set(r.reaction,(counts.get(r.reaction)||0)+1);if(r.user_id===user.id)mine=r.reaction;});el("storyReactionList").querySelectorAll("button").forEach(b=>{const n=counts.get(b.dataset.reaction)||0;b.classList.toggle("active",mine===b.dataset.reaction);b.title=n?`${b.dataset.reaction} ${n}`:b.dataset.reaction;b.innerHTML=`${b.dataset.reaction}${n?`<small>${n}</small>`:""}`;});}
  function nextStory(){clearTimer();if(storyIndex<currentGroup.length-1){storyIndex++;showStory();return;}const next=groups[groupIndex+1];if(next){currentGroup=next.stories;groupIndex++;storyIndex=0;showStory();}else closeViewer();}
  function prevStory(){clearTimer();if(storyIndex>0){storyIndex--;showStory();return;}const prev=groups[groupIndex-1];if(prev){currentGroup=prev.stories;groupIndex--;storyIndex=currentGroup.length-1;showStory();}}
  function closeViewer(){clearTimer();paused=false;viewerStory=null;el("storyViewerOverlay")?.classList.remove("open");el("storyViewerOverlay")?.setAttribute("aria-hidden","true");if(db&&user)loadStories().catch(e=>console.warn("Refresh stories:",e));}
  async function react(emoji){if(!viewerStory)return;const existing=await db.from("user_story_reactions").select("id,reaction").eq("story_id",viewerStory.id).eq("user_id",user.id).maybeSingle();if(existing.error){toast("Could not load your reaction.",true);return;}const result=existing.data?.reaction===emoji?await db.from("user_story_reactions").delete().eq("story_id",viewerStory.id).eq("user_id",user.id):await db.from("user_story_reactions").upsert({story_id:viewerStory.id,user_id:user.id,reaction:emoji},{onConflict:"story_id,user_id"});if(result.error){toast(result.error.message,true);return;}toast(existing.data?.reaction===emoji?"Reaction removed.":"Reaction sent.");await loadReactions();}
  async function sendReply(){if(!viewerStory)return;const message=el("storyReplyInput").value.trim();if(!message)return;el("storyReplySend").disabled=true;const {error}=await db.from("user_story_replies").insert({story_id:viewerStory.id,user_id:user.id,message});el("storyReplySend").disabled=false;if(error){toast(error.message||"Reply could not be sent.",true);return;}el("storyReplyInput").value="";toast(`Reply sent: ${message}`);}

  async function showReplies(){if(!viewerStory||viewerStory.user_id!==user.id)return;const {data,error}=await db.from("user_story_replies").select("user_id,message,created_at").eq("story_id",viewerStory.id).order("created_at",{ascending:false}).limit(100);if(error){toast("Replies are unavailable.",true);return;}await loadProfiles((data||[]).map(r=>r.user_id));const lines=(data||[]).map(r=>`${nameFor(r.user_id)}: ${r.message} — ${new Date(r.created_at).toLocaleString()}`);alert(lines.length?`Replies to this status:\n\n${lines.join("\n\n")}`:"No replies yet.");}
  async function deleteCurrentStory(){if(!viewerStory||viewerStory.user_id!==user.id)return;if(!confirm("Delete this status? This cannot be undone."))return;const story=viewerStory;clearTimer();const {error}=await db.from("user_stories").delete().eq("id",story.id).eq("user_id",user.id);if(error){toast(error.message,true);return;}if(story.media_path){const r=await db.storage.from(BUCKET).remove([story.media_path]);if(r.error)console.warn("Story media cleanup pending:",r.error.message);}toast("Status deleted.");currentGroup.splice(storyIndex,1);if(currentGroup.length){if(storyIndex>=currentGroup.length)storyIndex=currentGroup.length-1;await showStory();}else closeViewer();await loadStories();}
  async function showViewers(){if(!viewerStory||viewerStory.user_id!==user.id)return;const {data,error}=await db.from("user_story_views").select("viewer_id,viewed_at").eq("story_id",viewerStory.id).order("viewed_at",{ascending:false});if(error){toast("Viewer list is unavailable.",true);return;}await loadProfiles((data||[]).map(v=>v.viewer_id));const lines=(data||[]).map(v=>`${nameFor(v.viewer_id)} — ${new Date(v.viewed_at).toLocaleString()}`);alert(lines.length?`People who viewed this status:\n\n${lines.join("\n")}`:"No views yet.");}
  async function init(client,authUser,profile){
    db=client;
    ownProfile=profile||{};
    try{
      const {data,error}=await db.auth.getUser();
      if(error)throw error;
      if(!data?.user?.id)throw new Error("No authenticated user is available for Stories.");
      user=data.user;
      if(authUser?.id&&authUser.id!==user.id)console.warn("Dashboard and Stories auth IDs differ; Stories will use Supabase's authenticated user.",{dashboardUserId:authUser.id,authenticatedUserId:user.id});
      installMarkup();
      await loadProfiles([user.id]);
      await loadStories();
    }catch(e){
      console.error("Stories initialization:",e);
      const strip=el("storiesStrip");
      if(strip)strip.innerHTML='<span class="story-muted">Stories could not load. Refresh the page to try again.</span>';
    }
  }
  window.LoversGHStories={init};
})();
