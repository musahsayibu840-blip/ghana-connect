'use strict';

const SUPABASE_URL = 'https://icmoskjyhldsqcyxhxui.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO';
const LOGIN_URL = 'login.html';
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'lovers-gh-admin-auth-v1' }
});
const $ = (id) => document.getElementById(id);
const state = { user: null, role: null, view: 'overview', sessionTimer: null, health: null, modules: {}, supportTicket: null };

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function fmtDate(value, withTime = false) {
  if (!value) return '—'; const date = new Date(value); if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
}
function num(value) { return Number(value || 0).toLocaleString(); }
function initials(email) { return String(email || 'LG').split('@')[0].split(/[ ._-]/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('') || 'LG'; }
function toast(message, type = 'info') {
  const el = $('toast'); if (!el) return;
  el.textContent = message; el.className = `toast ${type}`; el.hidden = false;
  clearTimeout(toast._timer); toast._timer = setTimeout(() => { el.hidden = true; }, 5200);
}
function errorText(error) { return error?.message || String(error || 'Unexpected error'); }
async function rpc(name, args = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}
async function adminApi(action, extra = {}) {
  const { data, error } = await db.functions.invoke('admin-api', { body: { action, ...extra } });
  if (error) throw new Error(error.message || `Admin API action failed: ${action}`);
  if (data?.error) throw new Error(data.error);
  return data;
}
function applyTheme(theme) {
  const value = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem('lgh_admin_theme', value); } catch (_) { /* storage may be blocked */ }
  $('themeColorMeta')?.setAttribute('content', value === 'light' ? '#f3f5f8' : '#08090b');
  const button = $('themeToggle');
  if (button) button.innerHTML = `<i class="fa-solid fa-${value === 'light' ? 'sun' : 'moon'}"></i><span>${value === 'light' ? 'Light' : 'Dark'}</span>`;
}
async function loadSidebar() {
  const mount = $('sidebarMount');
  let html = '';
  if (location.protocol !== 'file:') {
    try { const response = await fetch('sidebar.html', { cache: 'no-store' }); if (!response.ok) throw new Error(`sidebar.html returned ${response.status}`); html = await response.text(); }
    catch (error) { console.warn('Shared sidebar could not be fetched; using local fallback.', error); }
  }
  if (!html.trim()) html = $('sidebarFallback').innerHTML;
  mount.innerHTML = html;
  $('adminSidebar')?.classList.add('admin-sidebar');
  $('sidebarOverlay')?.addEventListener('click', closeMobileSidebar);
  $('menuToggle')?.addEventListener('click', () => { const opened = $('adminSidebar')?.classList.toggle('open') || false; $('sidebarOverlay')?.classList.toggle('show', opened); });
  $('sidebarLogout')?.addEventListener('click', signOut);
  $('adminNavigation')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]'); if (!button) return;
    renderView(button.dataset.view); closeMobileSidebar();
  });
}
function closeMobileSidebar() { $('adminSidebar')?.classList.remove('open'); $('sidebarOverlay')?.classList.remove('show'); }
function setIdentity() {
  const email = state.user?.email || 'Administrator';
  $('sidebarAdminEmail') && ($('sidebarAdminEmail').textContent = email);
  $('sidebarAdminRole') && ($('sidebarAdminRole').textContent = String(state.role || 'admin').replaceAll('_', ' ').toUpperCase());
  $('sidebarAvatar') && ($('sidebarAvatar').textContent = initials(email));
  const roleViews = {
    owner: Object.keys(titles), super_admin: Object.keys(titles),
    moderator: ['overview','members','content','communities','live','businesses','integrations','storage','audit','security'],
    support: ['overview','members','support','help','support-team','support-settings','integrations','audit','security'],
    finance: ['overview','events','billing','integrations','storage','audit','security']
  };
  const allowed = roleViews[state.role] || ['overview','security'];
  document.querySelectorAll('#adminNavigation [data-view]').forEach(button => button.classList.toggle('hidden', !allowed.includes(button.dataset.view)));
  $('grantAdminForm')?.classList.toggle('hidden', state.role !== 'owner');
}

async function authenticate() {
  const message = $('authMessage');
  try {
    const freshLoginAt = Number(sessionStorage.getItem('lgh_admin_fresh_login') || 0);
    if (!freshLoginAt || Date.now() - freshLoginAt > 15 * 60 * 1000) throw new Error('Your fresh administrator sign-in has expired. Open the admin login page.');
    const { data: sessionData, error: sessionError } = await db.auth.getSession();
    if (sessionError || !sessionData.session) throw new Error('No authenticated admin session. Sign in again.');
    const { data: userData, error: userError } = await db.auth.getUser();
    if (userError || !userData.user) throw new Error('Your administrator session could not be verified.');
    const signInAt = userData.user.last_sign_in_at ? new Date(userData.user.last_sign_in_at).getTime() : 0;
    if (!signInAt || Date.now() - signInAt > 15 * 60 * 1000) throw new Error('The admin sign-in is older than the allowed entry window. Sign in again.');
    const access = await rpc('admin_is_authorized');
    if (!access?.authorized || !access.role) throw new Error('This account does not have an active LOVERS GH administrator role.');
    state.user = userData.user; state.role = access.role;
    const registered = await rpc('admin_register_session', { p_user_agent: navigator.userAgent.slice(0, 500) });
    if (!registered?.registered) throw new Error('Administrator session could not be registered.');
    message.textContent = 'Access verified. Loading your workspace…';
    $('authGate').classList.add('hidden'); $('appShell').classList.remove('hidden');
    await loadSidebar(); setIdentity(); startPresenceHeartbeat();
    return true;
  } catch (error) {
    console.error('Admin access check failed:', error);
    if (message) message.textContent = errorText(error);
    try { sessionStorage.removeItem('lgh_admin_fresh_login'); } catch (_) { /* noop */ }
    await db.auth.signOut().catch(() => {});
    setTimeout(() => { if (location.pathname.endsWith('/index.html') || location.pathname.endsWith('index.html')) location.replace(LOGIN_URL); }, 1800);
    return false;
  }
}
function startPresenceHeartbeat() {
  clearInterval(state.sessionTimer);
  state.sessionTimer = setInterval(async () => {
    try {
      const result = await rpc('admin_touch_session');
      if (!result?.active) { toast('This admin session has been revoked. Signing out.', 'error'); await signOut(); }
    } catch (error) {
      console.warn('Admin presence heartbeat failed:', errorText(error));
      $('sessionStatus') && ($('sessionStatus').textContent = 'Presence check failed');
    }
  }, 60000);
}
async function signOut() {
  try { clearInterval(state.sessionTimer); await db.auth.signOut(); } finally {
    try { sessionStorage.removeItem('lgh_admin_fresh_login'); } catch (_) { /* noop */ }
    location.replace(LOGIN_URL);
  }
}

const titles = {
  overview: 'Overview', members: 'Members', content: 'Content & reports', communities: 'Communities', dating: 'Dating & messaging',
  live: 'Live & stories', events: 'Events & payouts', businesses: 'Business listings', ai: 'AI assistant', billing: 'Premium & billing',
  support: 'Support inbox', help: 'Help centre', 'support-team': 'Support team', 'support-settings': 'Support settings',
  integrations: 'APIs & integrations', storage: 'Storage & data', admins: 'Admin access', audit: 'Audit trail', security: 'Security'
};
function renderView(view, options = {}) {
  if (!titles[view]) view = 'overview';
  const roleViews = { owner:Object.keys(titles), super_admin:Object.keys(titles), moderator:['overview','members','content','communities','live','businesses','integrations','storage','audit','security'], support:['overview','members','support','help','support-team','support-settings','integrations','audit','security'], finance:['overview','events','billing','integrations','storage','audit','security'] };
  if (!(roleViews[state.role] || ['overview','security']).includes(view)) { view='overview'; toast('This section is not available for your administrator role.','error'); }
  state.view = view;
  $('pageTitle').textContent = titles[view];
  document.querySelectorAll('#adminNavigation [data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  if (!options.noHistory) history.replaceState(null, '', `#${view}`);
  const mount = $('pageMount'); mount.innerHTML = `<div class="page-head"><div><div class="eyebrow">LOVERS GH · PLATFORM OPERATIONS</div><h1>${esc(titles[view])}</h1><p>Secure administration workspace. Actions are recorded where the database supports an audit trail.</p></div></div><div class="empty"><span class="loader"></span>Loading ${esc(titles[view].toLowerCase())}…</div>`;
  const renderers = {
    overview: viewOverview, members: viewMembers, content: viewContent, communities: viewCommunities, dating: viewDating, live: viewLive,
    events: viewEvents, businesses: viewBusinesses, ai: viewAI, billing: viewBilling, support: viewSupport, help: viewHelp,
    'support-team': viewSupportTeam, 'support-settings': viewSupportSettings, integrations: viewIntegrations,
    storage: viewStorage, admins: viewAdmins, audit: viewAudit, security: viewSecurity
  };
  Promise.resolve(renderers[view]()).catch(error => { console.error(`${view} view failed`, error); mount.innerHTML += `<div class="notice danger">Could not load this section: ${esc(errorText(error))}</div>`; });
}
function pageHead(eyebrow, title, description, actions = '') {
  return `<div class="page-head"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1><p>${esc(description)}</p></div><div class="page-actions">${actions}</div></div>`;
}
function statCard(label, value, icon, foot = '') {
  return `<article class="stat"><div class="stat-head"><span>${esc(label)}</span><span class="stat-icon"><i class="fa-solid ${icon}"></i></span></div><div class="stat-value">${esc(value)}</div><div class="stat-foot">${esc(foot)}</div></article>`;
}
function panel(title, body, subtitle = '') {
  return `<section class="panel"><div class="panel-head"><h3>${esc(title)}</h3>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</div>${body}</section>`;
}
function empty(message) { return `<div class="empty">${esc(message)}</div>`; }
function pill(value) { const v = String(value || 'unknown').toLowerCase(); const kind = ['active','healthy','published','approved','resolved','closed','success','paid'].includes(v) ? 'good' : ['error','failed','rejected','banned','suspended','blocked','unreachable'].includes(v) ? 'bad' : ['pending','warning','held','in_progress','configured_unverified'].includes(v) ? 'pending' : ''; return `<span class="pill ${kind}">${esc(v.replaceAll('_', ' '))}</span>`; }
function actionButton(label, action, attrs = '') { return `<button type="button" class="btn ${attrs}" data-action="${esc(action)}">${esc(label)}</button>`; }
function bindAction(id, event, handler) { $(id)?.addEventListener(event, handler); }

async function viewOverview() {
  const [stats, audit] = await Promise.all([rpc('admin_get_overview'), rpc('admin_recent_audit', { p_limit: 8 })]);
  const rows = Array.isArray(audit) ? audit : [];
  const metric = (key) => num(stats?.[key] ?? 0);
  $('pageMount').innerHTML = pageHead('Live platform snapshot', 'Good to see you in the control centre', 'An operational view of registered accounts, product modules and recent administrative activity.', `<button class="btn" id="overviewHealth"><i class="fa-solid fa-heart-pulse"></i> Run system checks</button><button class="btn primary" id="overviewRefresh"><i class="fa-solid fa-rotate"></i> Refresh overview</button>`)
    + `<div class="grid">${statCard('Total members',metric('total_members'),'fa-users','Registered profiles')}${statCard('Active accounts',metric('active_members'),'fa-user-check','Account status = active')}${statCard('Restricted accounts',metric('restricted_members'),'fa-user-lock','Suspended, blocked or banned')}${statCard('Posts',metric('total_posts'),'fa-photo-film','Feed content')}${statCard('Events',metric('total_events'),'fa-calendar-days','Platform event listings')}${statCard('Communities',metric('total_communities'),'fa-people-group','Community spaces')}${statCard('Subscriptions',metric('total_subscriptions'),'fa-credit-card','Subscription records')}${statCard('Live rooms',metric('total_live_rooms'),'fa-tower-broadcast','All stored room records')}</div>`
    + `<div class="section-title"><div><h2>Operational controls</h2><p>Click a module to manage it without leaving this workspace.</p></div></div><div class="grid three">${moduleCard('Members','Review profiles and account restrictions','fa-users','members')}${moduleCard('Content moderation','Review posts, comments and reports','fa-shield-halved','content')}${moduleCard('Communities','Monitor communities and member activity','fa-people-group','communities')}${moduleCard('Events & payouts','Inspect ticketing and payout requests','fa-calendar-days','events')}${moduleCard('Premium billing','Review subscriptions, prices and payment records','fa-credit-card','billing')}${moduleCard('Provider health','Check Paystack, Arkesel, Supabase and storage','fa-plug','integrations')}${moduleCard('AI safety & usage','Review AI conversation metadata','fa-wand-magic-sparkles','ai')}</div>`
    + `<div class="grid two"><div class="section-title"><div><h2>Recent admin activity</h2><p>Latest audit entries returned by Supabase.</p></div></div><div class="section-title"><div><h2>System readiness</h2><p>Run checks before relying on provider status.</p></div></div></div><div class="grid two">${panel('Audit trail', rows.length ? `<div class="data-list">${rows.map(a=>`<div class="data-row"><strong>${esc(String(a.action||'Admin activity').replaceAll('_',' '))}</strong><span>${esc(a.actor_email||a.target_email||a.target_label||'—')} · ${esc(fmtDate(a.created_at,true))}</span></div>`).join('')}</div>` : empty('No audit records returned.'), 'Latest 8')}${panel('Health checks', `<div id="overviewHealthResults" class="notice">System checks have not been run during this visit. Use “Run system checks” to query providers server-side.</div>`, 'On demand')}</div>`;
  bindAction('overviewHealth','click',async()=>{const el=$('overviewHealthResults');el.innerHTML='<span class="loader"></span>Checking services…';try{const res=await adminApi('health-check');state.health=res;el.innerHTML=renderHealthCompact(res.checks);toast('System health checks completed.','success');}catch(e){el.innerHTML=`<span class="error">${esc(errorText(e))}</span>`;toast(errorText(e),'error');}});
  bindAction('overviewRefresh','click',()=>renderView('overview'));
}
function moduleCard(name, desc, icon, view) { return `<button class="module-card" type="button" data-open-view="${esc(view)}" style="width:100%;text-align:left;color:inherit"><span class="module-ico"><i class="fa-solid ${icon}"></i></span><span><b>${esc(name)}</b><small>${esc(desc)}</small></span></button>`; }
function renderHealthCompact(checks = []) { return `<div class="data-list">${checks.map(c=>`<div class="data-row"><strong>${esc(c.name)}</strong><span>${pill(c.status)} ${c.latencyMs!=null?`${num(c.latencyMs)} ms`:''}</span></div>`).join('')}</div>`; }

async function viewMembers() {
  $('pageMount').innerHTML = pageHead('Account administration','Member directory','Search member profiles, inspect account status and apply restrictions. Role changes and auth bans are protected server-side.')
    + `<div class="panel"><div class="toolbar"><input class="input" id="memberSearch" placeholder="Search name, email, phone, city or status"><button class="btn primary" id="memberSearchBtn"><i class="fa-solid fa-magnifying-glass"></i> Search</button><button class="btn" id="memberReload">Reload</button></div><div id="memberTable">${empty('Loading members…')}</div></div><div class="notice" style="margin-top:14px">Suspending or banning an account updates the account-status ledger and then applies a Supabase Auth ban through the server function. Existing access tokens may remain usable until expiry unless relevant RLS policies also check <span class="mono">profiles.account_status</span>.</div>`;
  const load = async () => {
    $('memberTable').innerHTML='<div class="loading"><span class="loader"></span>Loading member directory…</div>';
    const rows = await rpc('admin_list_members', { p_search: $('memberSearch').value.trim(), p_limit: 200 });
    const list = Array.isArray(rows) ? rows : [];
    $('memberTable').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>Member</th><th>Email / phone</th><th>Location</th><th>Verification</th><th>Account status</th><th>Joined</th><th>Action</th></tr></thead><tbody>${list.map(m=>`<tr><td><b>${esc(m.full_name||m.display_name||'Unnamed member')}</b><div class="muted mono">${esc(m.id)}</div></td><td>${esc(m.email||'—')}<div class="muted">${esc(m.phone||'')}</div></td><td>${esc([m.city,m.region,m.country].filter(Boolean).join(', ')||'—')}</td><td>${pill(m.verification_status||'not verified')}</td><td>${pill(m.account_status||'active')}<div class="muted">${esc(m.account_status_reason||'')}</div></td><td>${esc(fmtDate(m.created_at))}</td><td>${['owner','super_admin'].includes(state.role)?`<select class="select member-status" data-id="${esc(m.id)}" style="min-width:105px"><option value="active" ${m.account_status==='active'?'selected':''}>Active</option><option value="suspended" ${m.account_status==='suspended'?'selected':''}>Suspend</option><option value="banned" ${m.account_status==='banned'?'selected':''}>Ban</option><option value="blocked" ${m.account_status==='blocked'?'selected':''}>Block</option></select><button class="btn danger save-member" data-id="${esc(m.id)}">Save</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>` : empty('No member records matched your search.');
    document.querySelectorAll('.save-member').forEach(button => button.addEventListener('click', async () => {
      const id=button.dataset.id, status=document.querySelector(`.member-status[data-id="${CSS.escape(id)}"]`)?.value;
      const reason=prompt(`Reason for setting account status to ${status}:`); if(reason===null)return;
      if(!['owner','super_admin'].includes(state.role)){toast('Only owner and super administrators can apply or lift platform Auth bans.','error');return;}
      button.disabled=true; try { await rpc('admin_set_member_status',{p_user_id:id,p_status:status,p_reason:reason}); await adminApi('sync-member-auth-ban',{userId:id,status}); toast(`Member account marked ${status}.`,'success'); await load(); }
      catch(e){toast(`Status update may have been saved but Auth sync failed: ${errorText(e)}`,'error');try{await load();}catch(_){}}
      finally{button.disabled=false;}
    }));
  };
  bindAction('memberSearchBtn','click',load); bindAction('memberReload','click',load); bindAction('memberSearch','keydown',e=>{if(e.key==='Enter')load();}); await load();
}

const moduleConfigs = {
  content: {title:'Content & reports',desc:'Feed posts, comments, engagement signals and submitted reports.',tabs:[['posts','Posts'],['post_media','Post media'],['post_comments','Comments'],['post_likes','Likes'],['post_reposts','Reposts'],['post_saves','Saved posts'],['post_reports','Post reports']]},
  communities: {title:'Communities',desc:'Community spaces, posts, membership, join requests and moderation reports.',tabs:[['communities','Communities'],['community_posts','Community posts'],['community_members','Members'],['community_join_requests','Join requests'],['community_reports','Reports'],['community_categories','Categories'],['community_polls','Polls'],['community_poll_options','Poll options'],['community_poll_votes','Poll votes'],['community_post_media','Post media'],['community_comments','Comments'],['community_reactions','Reactions'],['community_bookmarks','Bookmarks'],['community_rules','Rules'],['community_bans','Bans'],['community_appeals','Appeals'],['community_invitations','Invitations'],['community_moderation_actions','Moderation actions']]},
  dating: {title:'Dating & messaging',desc:'Inspect matches, conversation records, requests, reports and safety blocks. Message content is intentionally redacted in the explorer.',tabs:[['matches','Matches'],['message_reports','Message reports'],['message_requests','Requests'],['user_blocks','Blocks'],['conversations','Conversations'],['messages','Message metadata'],['message_attachments','Attachments'],['message_reactions','Reactions'],['message_receipts','Receipts'],['notifications','Notifications']]},
  live: {title:'Live & stories',desc:'Moderate room status, participant records, blocks and story activity.',tabs:[['live_rooms','Live rooms'],['live_participants','Participants'],['live_room_blocks','Room blocks'],['user_stories','Stories'],['user_story_views','Views'],['user_story_reactions','Reactions'],['user_story_replies','Replies']]},
  businesses: {title:'Business listings',desc:'Review business profiles and approve, reject or return a listing to pending review.',tabs:[['businesses','Business profiles']]},
  ai: {title:'AI assistant',desc:'Review AI conversation and usage metadata. Prompt and response text is intentionally redacted in this administrative view.',tabs:[['ai_conversations','AI conversations'],['ai_messages','AI message metadata']]}
};
function renderExplorerHeader(view, activeModule) {
  const c=moduleConfigs[view]; const visibleTabs=(state.role==='moderator' && view==='dating')?c.tabs.filter(([module])=>module==='message_reports'):c.tabs; return pageHead('Product operations',c.title,c.desc)+`<div class="tabs">${visibleTabs.map(([module,label])=>`<button class="tab ${module===activeModule?'active':''}" data-module-tab="${module}">${label}</button>`).join('')}</div><div class="panel"><div class="toolbar"><input class="input" id="moduleSearch" placeholder="Search this module"><button class="btn primary" id="moduleSearchBtn">Search</button><button class="btn" id="moduleReload">Refresh</button><span class="muted" id="moduleCount"></span></div><div id="moduleRows">${empty('Loading records…')}</div></div>`;
}
async function drawModuleTable(module, search = '') {
  const container=$('moduleRows'); if(!container)return; container.innerHTML='<div class="loading"><span class="loader"></span>Reading database…</div>';
  const result=await rpc('admin_list_module_rows',{p_module:module,p_search:search,p_limit:100,p_offset:0});
  if(!result?.available){container.innerHTML=empty(result?.message||'This module is not present in the connected database.');$('moduleCount').textContent='Not installed';return;}
  const rows=Array.isArray(result.rows)?result.rows:[]; $('moduleCount').textContent=`${num(result.total)} records`; const canChangeStatus=['owner','super_admin'].includes(state.role)||(state.role==='moderator'&&['posts','community_posts','businesses'].includes(module));
  if(!rows.length){container.innerHTML=empty('No records found.');return;}
  const keys=Object.keys(rows[0]).filter(k=>!['body','content','message','text','prompt','response','transcript','access_token','refresh_token'].includes(k));
  const keySet=keys.slice(0,6);
  container.innerHTML=`<div class="table-wrap"><table><thead><tr>${keySet.map(k=>`<th>${esc(k.replaceAll('_',' '))}</th>`).join('')}<th>Details</th>${statusOptions[module]&&canChangeStatus?'<th>Control</th>':''}</tr></thead><tbody>${rows.map((row,index)=>`<tr>${keySet.map(k=>`<td>${renderCell(row[k])}</td>`).join('')}<td><button class="btn row-details" data-index="${index}">View JSON</button></td>${statusOptions[module]&&canChangeStatus?`<td><select class="select status-choice" data-index="${index}">${statusOptions[module].map(s=>`<option value="${s}" ${String(row.status||'')===s?'selected':''}>${s}</option>`).join('')}</select><button class="btn save-status" data-index="${index}">Save</button></td>`:''}</tr>`).join('')}</tbody></table></div><div id="rowDetail" style="margin-top:12px"></div>`;
  document.querySelectorAll('.row-details').forEach(b=>b.addEventListener('click',()=>{const row=rows[Number(b.dataset.index)];$('rowDetail').innerHTML=`<pre class="details-pre">${esc(JSON.stringify(row,null,2))}</pre>`;}));
  document.querySelectorAll('.save-status').forEach(b=>b.addEventListener('click',async()=>{const row=rows[Number(b.dataset.index)];const next=document.querySelector(`.status-choice[data-index="${b.dataset.index}"]`).value;if(!row.id){toast('This record has no id column; status action unavailable.','error');return;}const reason=prompt('Reason for this status change (recorded in admin audit):','');if(reason===null)return;try{await rpc('admin_update_module_status',{p_module:module,p_record_id:String(row.id),p_status:next,p_reason:reason});toast('Record status updated.','success');await drawModuleTable(module,$('moduleSearch').value.trim());}catch(e){toast(errorText(e),'error');}}));
  if(['post_reports','community_reports','message_reports'].includes(module)){
    const reviewButtons=rows.map((row,i)=>`<button class="btn" data-review="${i}">Review #${esc(row.id||i+1)}</button>`).join(' ');
    if(reviewButtons)container.insertAdjacentHTML('beforeend',`<div class="panel" style="margin-top:14px"><div class="panel-head"><h3>Record moderation decision</h3></div><p>Decisions are logged in the admin review ledger. This does not automatically delete, hide or ban the reported content.</p><div class="actions">${reviewButtons}</div></div>`);
    container.querySelectorAll('[data-review]').forEach(b=>b.addEventListener('click',async()=>{const row=rows[Number(b.dataset.review)];const decision=prompt('Decision: actioned, dismissed, or follow_up','follow_up');if(!['actioned','dismissed','follow_up'].includes(decision))return;const notes=prompt('Review notes (optional):','')??'';try{await rpc('admin_resolve_report',{p_report_type:module,p_report_id:String(row.id),p_decision:decision,p_notes:notes});toast('Moderation decision recorded.','success');}catch(e){toast(errorText(e),'error');}}));
  }
}
const statusOptions={posts:['published','draft'],community_posts:['published','draft','scheduled'],events:['draft','published','completed','cancelled'],businesses:['pending','approved','rejected']};
function renderCell(value) { if(value===null||value===undefined||value==='')return '<span class="muted">—</span>'; if(typeof value==='object')return `<span class="mono">${esc(JSON.stringify(value).slice(0,100))}${JSON.stringify(value).length>100?'…':''}</span>`; const text=String(value); if(text.length>80)return `<span title="${esc(text)}">${esc(text.slice(0,77))}…</span>`; return esc(text); }
async function explorerView(view, defaultModule) {
  $('pageMount').innerHTML=renderExplorerHeader(view,defaultModule);
  const open=async(module)=>{document.querySelectorAll('[data-module-tab]').forEach(b=>b.classList.toggle('active',b.dataset.moduleTab===module));await drawModuleTable(module,$('moduleSearch').value.trim());};
  document.querySelectorAll('[data-module-tab]').forEach(b=>b.addEventListener('click',()=>open(b.dataset.moduleTab)));
  bindAction('moduleSearchBtn','click',()=>drawModuleTable(defaultModule,$('moduleSearch').value.trim()));
  bindAction('moduleReload','click',()=>{const active=document.querySelector('[data-module-tab].active')?.dataset.moduleTab||defaultModule;drawModuleTable(active,$('moduleSearch').value.trim());});
  $('moduleSearch')?.addEventListener('keydown',e=>{if(e.key==='Enter')drawModuleTable(document.querySelector('[data-module-tab].active')?.dataset.moduleTab||defaultModule,$('moduleSearch').value.trim());});
  await open(defaultModule);
}
async function viewContent(){await explorerView('content','posts');}
async function viewCommunities(){await explorerView('communities','communities');}
async function viewDating(){await explorerView('dating','message_reports');}
async function viewLive(){await explorerView('live','live_rooms');}
async function viewBusinesses(){await explorerView('businesses','businesses');}
async function viewAI(){await explorerView('ai','ai_conversations');}

async function viewEvents() {
  $('pageMount').innerHTML=pageHead('Event operations','Events & payouts','Review published events, ticket records, check-ins and organiser withdrawal requests.')+`<div class="tabs"><button class="tab active" data-event-tab="events">Events</button><button class="tab" data-event-tab="event_tickets">Tickets</button><button class="tab" data-event-tab="event_ticket_scans">Ticket scans</button><button class="tab" data-event-tab="event_scanners">Scanner staff</button><button class="tab" data-event-tab="event_withdrawal_requests">Withdrawal requests</button><button class="tab" data-event-tab="event_organizer_payout_methods">Payout methods</button></div><div class="panel"><div class="toolbar"><input class="input" id="eventSearch" placeholder="Search selected event module"><button class="btn primary" id="eventSearchBtn">Search</button><button class="btn" id="eventRefresh">Refresh</button><span id="eventCount" class="muted"></span></div><div id="eventRows">${empty('Loading event data…')}</div></div><div class="notice" style="margin-top:14px">Withdrawal approval is a review decision only. It does not move money. Payment must be completed manually through the approved finance process and the reference recorded.</div>`;
  let module='events';
  const load=async()=>{const res=await rpc('admin_list_module_rows',{p_module:module,p_search:$('eventSearch').value.trim(),p_limit:100,p_offset:0});const rows=res.rows||[];$('eventCount').textContent=`${num(res.total)} records`;
    if(!rows.length){$('eventRows').innerHTML=empty(res.available?'No records found.':res.message||'Table not available.');return;}
    if(module==='event_withdrawal_requests'){
      $('eventRows').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Request</th><th>Amount</th><th>Recipient snapshot</th><th>Status</th><th>Created</th><th>Decision</th></tr></thead><tbody>${rows.map(r=>`<tr><td class="mono">${esc(r.id)}</td><td>${esc(r.currency||'GHS')} ${esc(r.amount_pesewas??'—')}<div class="muted">Minor unit amount</div></td><td>${esc(r.payout_name_snapshot||'—')}<div class="muted">${esc(r.payout_network_snapshot||'')} ${esc(r.payout_number_snapshot||'')}</div></td><td>${pill(r.status)}</td><td>${esc(fmtDate(r.created_at,true))}</td><td><select class="select withdrawal-decision" data-id="${esc(r.id)}"><option value="approved">Approve review</option><option value="held">Place on hold</option><option value="rejected">Reject</option></select><button class="btn save-withdrawal" data-id="${esc(r.id)}">Save</button></td></tr>`).join('')}</tbody></table></div>`;
      document.querySelectorAll('.save-withdrawal').forEach(b=>b.addEventListener('click',async()=>{const id=b.dataset.id,decision=document.querySelector(`.withdrawal-decision[data-id="${CSS.escape(id)}"]`).value,note=prompt('Finance review note:','');if(note===null)return;try{await rpc('admin_review_event_withdrawal',{p_request_id:id,p_decision:decision,p_note:note});toast('Withdrawal review decision saved. No transfer was made.','success');await load();}catch(e){toast(errorText(e),'error');}}));
    } else {
      const keys=Object.keys(rows[0]).slice(0,8);$('eventRows').innerHTML=`<div class="table-wrap"><table><thead><tr>${keys.map(k=>`<th>${esc(k.replaceAll('_',' '))}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${keys.map(k=>`<td>${renderCell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
  };
  document.querySelectorAll('[data-event-tab]').forEach(b=>b.addEventListener('click',()=>{module=b.dataset.eventTab;document.querySelectorAll('[data-event-tab]').forEach(x=>x.classList.toggle('active',x===b));load().catch(e=>toast(errorText(e),'error'));}));
  bindAction('eventSearchBtn','click',load);bindAction('eventRefresh','click',load);await load();
}

async function viewBilling() {
  $('pageMount').innerHTML=pageHead('Premium service administration','Premium & billing','Review subscriptions, payment records, webhook receipts and published prices. Payment verification is performed through Paystack on the server.')+`<div class="tabs"><button class="tab active" data-bill-tab="user_subscriptions">Subscriptions</button><button class="tab" data-bill-tab="subscription_payments">Payments</button><button class="tab" data-bill-tab="subscription_prices">Prices</button><button class="tab" data-bill-tab="subscription_plans">Plans</button><button class="tab" data-bill-tab="subscription_webhook_events">Webhook receipts</button></div><div class="panel"><div class="toolbar"><input class="input" id="billSearch" placeholder="Search current billing records"><button class="btn primary" id="billSearchBtn">Search</button><button class="btn" id="billRefresh">Refresh</button><span class="muted" id="billCount"></span></div><div id="billRows">${empty('Loading billing records…')}</div></div><div class="notice" style="margin-top:14px">Payment records and webhook receipts are read for investigation. The admin UI never stores or displays Paystack secret keys. Do not manually mark a payment successful without a verified provider response.</div>`;
  let module='user_subscriptions';
  const load=async()=>{const res=await rpc('admin_list_module_rows',{p_module:module,p_search:$('billSearch').value.trim(),p_limit:100,p_offset:0});const rows=res.rows||[];$('billCount').textContent=`${num(res.total)} records`;
    if(!res.available||!rows.length){$('billRows').innerHTML=empty(res.message||'No records found.');return;}
    if(module==='subscription_prices'){
      $('billRows').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Price ID</th><th>Plan ID</th><th>Currency</th><th>Minor amount</th><th>Active</th></tr></thead><tbody>${rows.map(r=>`<tr><td class="mono">${esc(r.id)}</td><td class="mono">${esc(r.plan_id)}</td><td>${esc(r.currency)}</td><td>${esc(r.amount_minor)}</td><td>${pill(r.is_active?'active':'inactive')}</td></tr>`).join('')}</tbody></table></div><div class="notice" style="margin-top:12px">Prices are read-only here because the supplied subscription-api source explicitly validates the current GHS prices (monthly 2499 minor units and yearly 24999). Changing database amounts alone would cause checkout to stop. Update the checkout pricing guard and database price together before changing published pricing.</div>`;
    } else if(module==='subscription_payments'){
      $('billRows').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Reference</th><th>User</th><th>Provider</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>${rows.map(r=>`<tr><td class="mono">${esc(r.provider_reference||r.id)}</td><td class="mono">${esc(r.user_id)}</td><td>${esc(r.provider)}</td><td>${esc(r.currency)} ${esc(r.amount_minor)}</td><td>${pill(r.status)}</td><td>${r.provider==='paystack'&&r.status==='pending'?`<button class="btn verify-payment" data-ref="${esc(r.provider_reference)}">Verify with Paystack</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>`;
      document.querySelectorAll('.verify-payment').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Query Paystack and activate the subscription only if amount and currency match?'))return;try{const res=await adminApi('verify-paystack-payment',{reference:b.dataset.ref});toast(res.message||'Payment verified.','success');await load();}catch(e){toast(errorText(e),'error');}}));
    } else if(module==='user_subscriptions') {
      $('billRows').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Subscription ID</th><th>User</th><th>Status</th><th>Provider</th><th>Period end</th><th>Cancel at period end flag</th></tr></thead><tbody>${rows.map(r=>`<tr><td class="mono">${esc(r.id)}</td><td class="mono">${esc(r.user_id)}</td><td>${pill(r.status)}</td><td>${esc(r.provider||'—')}</td><td>${esc(fmtDate(r.current_period_end))}</td><td>${esc(r.cancel_at_period_end)}</td></tr>`).join('')}</tbody></table></div><div class="notice" style="margin-top:12px">The source code provided does not contain a safe Paystack recurring-plan cancellation endpoint. This flag is displayed for auditing only; no cancellation action is offered here.</div>`;
    } else if(module==='subscription_plans') {
      $('billRows').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Plan</th><th>Code</th><th>Billing interval</th><th>Active</th><th>Control</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.plan_name||'')}</td><td>${esc(r.plan_code||'')}</td><td>${esc(r.billing_interval||'')}</td><td>${pill(r.is_active?'active':'inactive')}</td><td><button class="btn toggle-plan" data-id="${esc(r.id)}" data-next="${r.is_active?'false':'true'}">${r.is_active?'Deactivate':'Activate'}</button></td></tr>`).join('')}</tbody></table></div>`;
      document.querySelectorAll('.toggle-plan').forEach(b=>b.addEventListener('click',async()=>{const next=b.dataset.next==='true';if(!confirm(`${next?'Activate':'Deactivate'} this plan? This affects availability for future checkouts.`))return;try{await rpc('admin_update_subscription_plan',{p_plan_id:b.dataset.id,p_is_active:next});toast('Subscription plan updated.','success');await load();}catch(e){toast(errorText(e),'error');}}));
    } else {const keys=Object.keys(rows[0]).slice(0,8);$('billRows').innerHTML=`<div class="table-wrap"><table><thead><tr>${keys.map(k=>`<th>${esc(k.replaceAll('_',' '))}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${keys.map(k=>`<td>${renderCell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
  };
  document.querySelectorAll('[data-bill-tab]').forEach(b=>b.addEventListener('click',()=>{module=b.dataset.billTab;document.querySelectorAll('[data-bill-tab]').forEach(x=>x.classList.toggle('active',x===b));load().catch(e=>toast(errorText(e),'error'));}));bindAction('billSearchBtn','click',load);bindAction('billRefresh','click',load);await load();
}

async function viewSupport() {
  $('pageMount').innerHTML=pageHead('Customer care operations','Support inbox','Handle customer tickets, assign support staff, send public replies and leave internal notes.')+`<div class="grid two"><div class="panel"><div class="toolbar"><input class="input" id="ticketSearch" placeholder="Search ticket, subject or customer ID"><select class="select" id="ticketStatusFilter" style="max-width:140px"><option value="all">All statuses</option><option>open</option><option>in_progress</option><option>waiting_for_user</option><option>resolved</option><option>closed</option></select><button class="btn primary" id="ticketSearchBtn">Search</button></div><div id="ticketQueue">${empty('Loading tickets…')}</div></div><div class="panel"><div class="panel-head"><h3>Ticket workspace</h3><small id="ticketDetailCaption">Select a ticket</small></div><div id="ticketDetail">${empty('Choose a ticket from the queue to view its conversation and respond.')}</div></div></div>`;
  const loadQueue=async()=>{const result=await rpc('admin_list_module_rows',{p_module:'support_tickets',p_search:$('ticketSearch').value.trim(),p_limit:100,p_offset:0});let rows=result.rows||[];const status=$('ticketStatusFilter').value;if(status!=='all')rows=rows.filter(x=>x.status===status);$('ticketQueue').innerHTML=rows.length?rows.map(t=>`<button class="data-row ticket-pick" data-id="${esc(t.id)}" style="width:100%;text-align:left"><strong>${esc(t.subject||t.ticket_number||t.id)}<small class="muted" style="display:block">${esc(t.ticket_number||'')} · ${esc(fmtDate(t.updated_at||t.created_at,true))}</small></strong><span>${pill(t.status)} ${pill(t.priority)}</span></button>`).join(''):empty('No support tickets match the filters.');document.querySelectorAll('.ticket-pick').forEach(b=>b.addEventListener('click',()=>loadTicket(b.dataset.id)));};
  async function loadTicket(id){$('ticketDetail').innerHTML='<div class="loading"><span class="loader"></span>Loading ticket…</div>';const data=await rpc('admin_get_support_ticket',{p_ticket_id:id});const t=data.ticket;state.supportTicket=t;$('ticketDetailCaption').textContent=t.ticket_number||id;
    $('ticketDetail').innerHTML=`<div class="notice"><b>${esc(t.subject)}</b><div class="muted">${esc(t.ticket_number||id)} · customer ${esc(t.user_id)} · ${esc(fmtDate(t.created_at,true))}</div><p>${esc(t.description||'')}</p></div><div class="toolbar" style="margin-top:12px"><select class="select" id="ticketStatus" style="max-width:150px">${['open','in_progress','waiting_for_user','resolved','closed'].map(x=>`<option value="${x}" ${t.status===x?'selected':''}>${x.replaceAll('_',' ')}</option>`).join('')}</select><select class="select" id="ticketPriority" style="max-width:125px">${['low','normal','high','urgent'].map(x=>`<option value="${x}" ${t.priority===x?'selected':''}>${x}</option>`).join('')}</select><input class="input" id="ticketAssign" placeholder="Assignee UUID (optional)" value="${esc(t.assigned_to||'')}" style="max-width:220px"><button class="btn primary" id="ticketSave">Save ticket</button></div><div class="section-title"><h2>Conversation</h2><span class="muted">${(data.messages||[]).length} messages</span></div><div id="ticketMessages" class="data-list">${(data.messages||[]).map(m=>`<div class="message ${m.is_internal?'internal':''}"><div class="meta"><b>${esc(m.sender_role||'customer')} ${m.is_internal?'· INTERNAL NOTE':''}</b><span>${esc(fmtDate(m.created_at,true))}</span></div><div class="body">${esc(m.body)}</div></div>`).join('')||empty('No messages yet.')}</div><div class="section-title"><h2>Customer attachments</h2></div><div id="ticketAttachments" class="data-list">${(data.attachments||[]).map(a=>`<div class="data-row"><strong>${esc(a.file_name||'Attachment')}<small class="muted" style="display:block">${esc(a.mime_type||'File')} · ${num(a.size_bytes)} bytes</small></strong><button type="button" class="btn attachment-open" data-path="${esc(a.storage_path)}">Generate secure link</button></div>`).join('')||empty('No attachments were included.')}</div><form id="ticketReplyForm"><div class="field"><label>Reply or internal note</label><textarea class="textarea" id="ticketReplyBody" maxlength="10000" required></textarea></div><label class="muted" style="font-size:10px"><input type="checkbox" id="ticketInternal"> Save as internal note (not sent to customer)</label><div class="actions"><button class="btn primary" type="submit">Add message</button></div></form>`;
    bindAction('ticketSave','click',async()=>{try{await rpc('admin_support_update_ticket',{p_ticket_id:id,p_status:$('ticketStatus').value,p_priority:$('ticketPriority').value,p_assigned_to:$('ticketAssign').value.trim()||null});toast('Ticket updated.','success');await loadQueue();}catch(e){toast(errorText(e),'error');}});
    document.querySelectorAll('.attachment-open').forEach(button=>button.addEventListener('click',async()=>{button.disabled=true;button.textContent='Generating…';try{const result=await adminApi('create-support-attachment-link',{ticketId:id,storagePath:button.dataset.path});const link=document.createElement('a');link.className='btn primary';link.href=result.signedUrl;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open attachment (5 min)';button.replaceWith(link);}catch(err){button.disabled=false;button.textContent='Try again';toast(errorText(err),'error');}}));
    bindAction('ticketReplyForm','submit',async e=>{e.preventDefault();const body=$('ticketReplyBody').value.trim();if(!body)return;try{await rpc('admin_support_add_message',{p_ticket_id:id,p_body:body,p_is_internal:$('ticketInternal').checked});toast($('ticketInternal').checked?'Internal note added.':'Reply added to the support conversation.','success');await loadTicket(id);}catch(err){toast(errorText(err),'error');}});
  }
  bindAction('ticketSearchBtn','click',loadQueue);bindAction('ticketStatusFilter','change',loadQueue);await loadQueue();
}

async function viewHelp() {
  $('pageMount').innerHTML=pageHead('Customer self-service','Help centre','Create and maintain published help articles used by the LOVERS GH client help centre.')+`<div class="grid two"><div class="panel"><div class="panel-head"><h3>Article editor</h3><small>Owner / super admin</small></div><form id="articleForm"><input type="hidden" id="articleId"><div class="field"><label>Title</label><input class="input" id="articleTitle" maxlength="180" required></div><div class="form-grid"><div class="field"><label>Slug</label><input class="input" id="articleSlug" maxlength="180" required></div><div class="field"><label>Category</label><input class="input" id="articleCategory"></div></div><div class="field"><label>Excerpt</label><textarea class="textarea" id="articleExcerpt"></textarea></div><div class="field"><label>Article content</label><textarea class="textarea" id="articleContent" required style="min-height:210px"></textarea></div><div class="actions"><label><input type="checkbox" id="articlePublished"> Published</label><label><input type="checkbox" id="articleFeatured"> Featured</label></div><div class="actions"><button class="btn primary" type="submit">Save article</button><button class="btn" type="reset" id="articleClear">Clear form</button></div></form></div><div class="panel"><div class="panel-head"><h3>Existing articles</h3><button class="btn" id="articlesRefresh">Refresh</button></div><div id="articleList">${empty('Loading articles…')}</div></div></div>`;
  if(!['owner','super_admin'].includes(state.role)) $('articleForm')?.querySelectorAll('input,textarea,button').forEach(el=>el.disabled=true);
  const load=async()=>{const result=await rpc('admin_list_module_rows',{p_module:'support_articles',p_search:'',p_limit:100,p_offset:0});const rows=result.rows||[];$('articleList').innerHTML=rows.length?rows.map(a=>`<div class="data-row"><strong>${esc(a.title)}<small class="muted" style="display:block">${esc(a.slug)} · ${a.is_published?'Published':'Draft'} · ${a.is_featured?'Featured':''}</small></strong><button class="btn article-edit" data-id="${esc(a.id)}">Edit</button></div>`).join(''):empty('No help articles have been created.');document.querySelectorAll('.article-edit').forEach(b=>b.addEventListener('click',()=>{const a=rows.find(x=>String(x.id)===b.dataset.id);$('articleId').value=a.id;$('articleTitle').value=a.title||'';$('articleSlug').value=a.slug||'';$('articleCategory').value=a.category||'';$('articleExcerpt').value=a.excerpt||'';$('articleContent').value=a.content||'';$('articlePublished').checked=!!a.is_published;$('articleFeatured').checked=!!a.is_featured;window.scrollTo({top:0,behavior:'smooth'});}));};
  bindAction('articleForm','submit',async e=>{e.preventDefault();try{await rpc('admin_support_save_article',{p_article_id:$('articleId').value||null,p_title:$('articleTitle').value.trim(),p_slug:$('articleSlug').value.trim(),p_category:$('articleCategory').value.trim(),p_excerpt:$('articleExcerpt').value.trim(),p_content:$('articleContent').value,p_is_published:$('articlePublished').checked,p_is_featured:$('articleFeatured').checked});toast('Help article saved.','success');$('articleForm').reset();$('articleId').value='';await load();}catch(err){toast(errorText(err),'error');}});bindAction('articlesRefresh','click',load);bindAction('articleClear','click',()=>{$('articleId').value='';});await load();
}

async function viewSupportTeam() {
  $('pageMount').innerHTML=pageHead('Customer care permissions','Support team','Manage the support handlers used by the existing support workflow. Adding or removing a handler uses the project’s existing manage_support_staff RPC through an owner-checked wrapper.')+`<div class="grid two"><div class="panel"><h3>Add / update support handler</h3><form id="staffForm"><div class="field"><label>Supabase Auth user UUID</label><input class="input" id="staffUserId" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" required></div><div class="field"><label>Support role</label><select class="select" id="staffRole"><option value="agent">Support agent</option><option value="owner">Support owner</option></select></div><button class="btn primary" type="submit">Add / update handler</button></form><p class="file-tip">Use the user UUID from Supabase Authentication. This list is separate from platform administrator roles.</p></div><div class="panel"><div class="panel-head"><h3>Current support staff</h3><button class="btn" id="staffRefresh">Refresh</button></div><div id="staffList">${empty('Loading support team…')}</div></div></div>`;
  if(state.role!=='owner') $('staffForm')?.classList.add('hidden');
  const load=async()=>{const result=await rpc('admin_list_module_rows',{p_module:'support_staff',p_search:'',p_limit:100,p_offset:0});const rows=result.rows||[];$('staffList').innerHTML=rows.length?rows.map(x=>`<div class="data-row"><strong>${esc(x.role)}<small class="muted" style="display:block">${esc(x.user_id)} · ${esc(fmtDate(x.created_at))}</small></strong>${state.role==='owner'?`<button class="btn danger staff-remove" data-id="${esc(x.user_id)}">Remove</button>`:''}</div>`).join(''):empty('No support handlers configured.');document.querySelectorAll('.staff-remove').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Remove this support handler?'))return;try{await rpc('admin_support_staff_action',{p_user_id:b.dataset.id,p_role:null,p_action:'remove'});toast('Support handler removed.','success');await load();}catch(e){toast(errorText(e),'error');}}));};
  bindAction('staffForm','submit',async e=>{e.preventDefault();try{await rpc('admin_support_staff_action',{p_user_id:$('staffUserId').value.trim(),p_role:$('staffRole').value,p_action:'upsert'});toast('Support handler saved.','success');$('staffForm').reset();await load();}catch(err){toast(errorText(err),'error');}});bindAction('staffRefresh','click',load);await load();
}

async function viewSupportSettings() {
  $('pageMount').innerHTML=pageHead('Customer contact configuration','Support settings','Update public support contact channels and the ticket categories customers can choose when opening a support request.')+`<div class="grid two"><div class="panel"><div class="panel-head"><h3>Contact destinations</h3></div><form id="supportSettingsForm"><div class="field"><label>Support email</label><input class="input" id="support_email" type="email"></div><div class="form-grid"><div class="field"><label>Facebook URL</label><input class="input" id="facebook_url"></div><div class="field"><label>Instagram URL</label><input class="input" id="instagram_url"></div><div class="field"><label>TikTok URL</label><input class="input" id="tiktok_url"></div><div class="field"><label>YouTube URL</label><input class="input" id="youtube_url"></div><div class="field"><label>X URL</label><input class="input" id="x_url"></div><div class="field"><label>WhatsApp channel URL</label><input class="input" id="whatsapp_channel_url"></div><div class="field full"><label>WhatsApp community URL</label><input class="input" id="whatsapp_community_url"></div></div><div class="actions"><button class="btn primary" type="submit">Save settings</button><button class="btn" type="button" id="supportSettingsReload">Reload</button></div></form></div><div class="panel"><div class="panel-head"><h3>Ticket categories</h3><button class="btn" id="categoryReload">Refresh</button></div><form id="categoryForm"><input type="hidden" id="categoryId"><div class="field"><label>Name</label><input class="input" id="categoryName" required maxlength="80"></div><div class="field"><label>Description</label><textarea class="textarea" id="categoryDescription"></textarea></div><div class="form-grid"><div class="field"><label>Sort order</label><input class="input" id="categorySort" type="number" min="0" value="0"></div><div class="field"><label>Visibility</label><select class="select" id="categoryActive"><option value="true">Active</option><option value="false">Inactive</option></select></div></div><div class="actions"><button class="btn primary" type="submit">Save category</button><button class="btn" type="reset" id="categoryClear">Clear</button></div></form><div id="categoryList" style="margin-top:14px">Loading categories…</div></div></div>`;
  const fields=['support_email','facebook_url','instagram_url','tiktok_url','youtube_url','x_url','whatsapp_channel_url','whatsapp_community_url'];
  if(!['owner','super_admin'].includes(state.role)) $('supportSettingsForm')?.querySelectorAll('input,button').forEach(el=>el.disabled=true);
  const load=async()=>{const result=await rpc('admin_list_module_rows',{p_module:'support_settings',p_search:'',p_limit:5,p_offset:0});const data=result.rows?.[0];if(!data)throw new Error('support_settings row id=1 was not found or access is unavailable.');fields.forEach(k=>{if($(k))$(k).value=data[k]||'';});};
  const ownerEditable=['owner','super_admin'].includes(state.role);
  if(!ownerEditable){$('supportSettingsForm')?.querySelectorAll('input,button').forEach(el=>el.disabled=true);$('categoryForm')?.querySelectorAll('input,textarea,select,button').forEach(el=>el.disabled=true);}
  const loadCategories=async()=>{const res=await rpc('admin_list_module_rows',{p_module:'support_categories',p_search:'',p_limit:100,p_offset:0});const rows=res.rows||[];$('categoryList').innerHTML=rows.length?rows.map(c=>`<div class="data-row"><strong>${esc(c.name)}<small class="muted" style="display:block">${esc(c.description||'')} · sort ${esc(c.sort_order??0)}</small></strong><span>${pill(c.is_active?'active':'inactive')} ${ownerEditable?`<button class="btn category-edit" data-id="${esc(c.id)}">Edit</button>`:''}</span></div>`).join(''):empty('No ticket categories created.');document.querySelectorAll('.category-edit').forEach(b=>b.addEventListener('click',()=>{const c=rows.find(x=>String(x.id)===b.dataset.id);$('categoryId').value=c.id;$('categoryName').value=c.name||'';$('categoryDescription').value=c.description||'';$('categorySort').value=c.sort_order??0;$('categoryActive').value=String(!!c.is_active);}));};
  bindAction('supportSettingsReload','click',()=>load().catch(e=>toast(errorText(e),'error')));bindAction('supportSettingsForm','submit',async e=>{e.preventDefault();try{await rpc('admin_support_update_settings',Object.fromEntries(fields.map(k=>[`p_${k}`, $(k).value.trim()])));toast('Support contact settings saved.','success');}catch(err){toast(errorText(err),'error');}});
  bindAction('categoryReload','click',()=>loadCategories().catch(e=>toast(errorText(e),'error')));bindAction('categoryForm','submit',async e=>{e.preventDefault();try{await rpc('admin_support_save_category',{p_category_id:$('categoryId').value||null,p_name:$('categoryName').value.trim(),p_description:$('categoryDescription').value.trim(),p_is_active:$('categoryActive').value==='true',p_sort_order:Number($('categorySort').value||0)});toast('Support ticket category saved.','success');$('categoryForm').reset();$('categoryId').value='';await loadCategories();}catch(err){toast(errorText(err),'error');}});bindAction('categoryClear','click',()=>$('categoryId').value='');await load();await loadCategories();
}

async function viewIntegrations() {
  $('pageMount').innerHTML=pageHead('External provider operations','APIs & integrations','Server-side checks for Paystack, Arkesel, Supabase, Storage and webhook records. Provider secrets are never sent to the browser.')+`<div class="notice" style="margin-bottom:15px">Checks call the <span class="mono">admin-api</span> Supabase Edge Function. It must be deployed and the server secrets configured before these controls can work. LiveKit is shown as configuration-only because the supplied archive does not contain a LiveKit health endpoint.</div><div class="actions" style="margin-bottom:15px"><button class="btn primary" id="runHealth"><i class="fa-solid fa-heart-pulse"></i> Run all checks</button><span class="muted" id="healthCheckedAt"></span></div><div class="grid three" id="healthCards">${empty('Run system checks to inspect the connected services.')}</div><div class="grid two" style="margin-top:16px"><section class="panel"><div class="panel-head"><h3>Send a test SMS</h3><small>Owner / super admin only</small></div><p>This sends a billable SMS through Arkesel. It is not an OTP and will be masked in the audit trail.</p><form id="testSmsForm"><div class="field"><label>Recipient in E.164 format</label><input class="input" id="smsPhone" placeholder="+233XXXXXXXXX" required></div><div class="field"><label>Message</label><textarea class="textarea" id="smsMessage" maxlength="200">LOVERS GH admin test: SMS service is reachable.</textarea></div><button class="btn primary" type="submit">Send test SMS</button></form><div id="smsStatus" class="status-line"></div></section><section class="panel"><div class="panel-head"><h3>Verify a subscription payment</h3><small>Owner / finance / super admin</small></div><p>Only pending Paystack payments already in the LOVERS GH payment ledger can be activated, after amount and currency match the provider verification response.</p><form id="verifyPaymentForm"><div class="field"><label>Paystack reference</label><input class="input" id="paymentReference" required maxlength="120"></div><button class="btn primary" type="submit">Verify payment</button></form><div id="paymentStatus" class="status-line"></div></section></div>`;
  const run=async()=>{const cards=$('healthCards');cards.innerHTML='<div class="panel"><span class="loader"></span>Contacting providers securely…</div>';try{const result=await adminApi('health-check');state.health=result;$('healthCheckedAt').textContent=`Last checked ${fmtDate(result.checkedAt,true)}`;cards.innerHTML=result.checks.map(c=>`<div class="panel"><div class="panel-head"><h3>${esc(c.name)}</h3>${pill(c.status)}</div><p>${esc(c.detail||'')}</p>${c.latencyMs!=null?`<div class="data-row"><strong>Latency</strong><span>${num(c.latencyMs)} ms</span></div>`:''}${c.balance!=null?`<div class="data-row"><strong>Balance</strong><span>${esc(c.balance)} ${esc(c.currency||'')}</span></div>`:''}${c.buckets?`<div class="data-list">${c.buckets.map(b=>`<div class="data-row"><strong>${esc(b.name)}</strong><span>${b.present?'Present':'Missing'}</span></div>`).join('')}</div>`:''}${c.pendingProcessing!=null?`<div class="data-row"><strong>Unprocessed recent webhook rows</strong><span>${num(c.pendingProcessing)}</span></div>`:''}</div>`).join('');toast('Provider and platform checks completed.','success');}catch(e){cards.innerHTML=`<div class="notice danger">${esc(errorText(e))}</div>`;toast(errorText(e),'error');}};
  if(!['owner','super_admin'].includes(state.role)) $('testSmsForm')?.classList.add('hidden');
  if(!['owner','super_admin','finance'].includes(state.role)) $('verifyPaymentForm')?.classList.add('hidden');
  bindAction('runHealth','click',run);bindAction('testSmsForm','submit',async e=>{e.preventDefault();if(!confirm('This sends a real SMS and may incur Arkesel charges. Continue?'))return;$('smsStatus').textContent='Sending test SMS…';try{const res=await adminApi('send-test-sms',{phone:$('smsPhone').value.trim(),message:$('smsMessage').value.trim()});$('smsStatus').textContent=res.message;toast('Test SMS accepted by the provider.','success');}catch(err){$('smsStatus').textContent=errorText(err);toast(errorText(err),'error');}});
  bindAction('verifyPaymentForm','submit',async e=>{e.preventDefault();if(!confirm('Verify this pending Paystack payment and activate its subscription only if amount/currency match?'))return;$('paymentStatus').textContent='Verifying with Paystack…';try{const res=await adminApi('verify-paystack-payment',{reference:$('paymentReference').value.trim()});$('paymentStatus').textContent=res.message||'Payment verified.';toast('Payment verification completed.','success');}catch(err){$('paymentStatus').textContent=errorText(err);toast(errorText(err),'error');}});
}

async function viewStorage() {
  $('pageMount').innerHTML=pageHead('Storage and data services','Storage & data','Review bucket availability and approximate row counts for the platform’s core data modules. This view does not expose private file URLs.')+`<div class="actions" style="margin-bottom:14px"><button class="btn primary" id="storageRefresh">Refresh storage and table checks</button></div><div class="grid two"><div class="panel"><div class="panel-head"><h3>Storage buckets</h3><small>Expected project buckets</small></div><div id="bucketList">${empty('Loading storage status…')}</div></div><div class="panel"><div class="panel-head"><h3>Module availability</h3><small>Database explorer checks</small></div><div id="tableChecks">${empty('Loading table availability…')}</div></div></div><div class="notice" style="margin-top:14px">Bucket availability is checked by the server. This page does not list every media object or allow bulk deletion. Delete or retention operations should be added only with a verified ownership model and audit policy.</div>`;
  const modules=['owner','super_admin'].includes(state.role)?['profiles','posts','communities','events','businesses','live_rooms','ai_conversations','ai_messages','user_subscriptions','support_tickets','subscription_payments','subscription_webhook_events']:state.role==='finance'?['events','user_subscriptions','subscription_payments','subscription_webhook_events']:state.role==='moderator'?['posts','communities','live_rooms']:['support_tickets','support_attachments'];
  const load=async()=>{const health=await adminApi('health-check');const storage=health.checks.find(c=>c.name==='Storage');$('bucketList').innerHTML=storage?.buckets?.map(b=>`<div class="data-row"><strong>${esc(b.name)}</strong><span>${pill(b.present?'present':'missing')}</span></div>`).join('')||empty('Storage status unavailable.');
    const results=await Promise.all(modules.map(async m=>{try{const r=await rpc('admin_list_module_rows',{p_module:m,p_search:'',p_limit:1,p_offset:0});return {module:m,available:r.available,total:r.total};}catch(e){return {module:m,available:false,error:errorText(e)};}}));
    $('tableChecks').innerHTML=results.map(r=>`<div class="data-row"><strong>${esc(r.module)}</strong><span>${r.available?`${num(r.total)} rows`:'Unavailable'}</span></div>`).join('');};
  bindAction('storageRefresh','click',()=>load().catch(e=>toast(errorText(e),'error')));await load();
}

async function viewAdmins() {
  $('pageMount').innerHTML=pageHead('Privileged access governance','Admin access','Review administrator roles and registered sessions. Owner-only actions can grant platform roles, remove access and revoke other administrators’ console sessions.')+`<div class="grid two"><div class="panel"><div class="panel-head"><h3>Administrator roster</h3><button class="btn" id="adminRosterRefresh">Refresh</button></div><div id="adminRoster">${empty('Loading administrator accounts…')}</div><form id="grantAdminForm" style="margin-top:15px"><div class="field"><label>User UUID</label><input class="input" id="grantAdminId" required></div><div class="form-grid"><div class="field"><label>Role</label><select class="select" id="grantAdminRole"><option value="super_admin">Super admin</option><option value="moderator">Moderator</option><option value="support">Support</option><option value="finance">Finance</option></select></div><div class="field"><label>Active</label><select class="select" id="grantAdminActive"><option value="true">Active</option><option value="false">Inactive</option></select></div></div><button class="btn primary" type="submit">Grant / update role</button></form></div><div class="panel"><div class="panel-head"><h3>Registered admin sessions</h3><small>Last 30 days</small></div><div id="adminSessions">${empty('Loading admin sessions…')}</div></div></div><div class="notice" style="margin-top:14px">Revoking an admin console session removes access to this workspace. It does not automatically sign the same user out of LOVERS GH as a normal member. Deactivating their admin role also revokes registered admin sessions.</div>`;
  if(state.role!=='owner') $('grantAdminForm')?.classList.add('hidden');
  const load=async()=>{const [admins,sessions]=await Promise.all([rpc('admin_list_admins'),rpc('admin_list_sessions')]);$('adminRoster').innerHTML=admins.length?`<div class="data-list">${admins.map(a=>`<div class="data-row"><strong>${esc(a.full_name||a.email||a.user_id)}<small class="muted" style="display:block">${esc(a.email||a.user_id)} · ${esc(a.role)}</small></strong><span>${pill(a.is_active?'active':'inactive')}<div class="muted">${num(a.active_session_count)} active · seen ${esc(fmtDate(a.last_seen_at,true))}</div><div class="actions"><button class="btn revoke-admin-sessions" data-id="${esc(a.user_id)}">Revoke sessions</button>${a.user_id!==state.user.id&&state.role==='owner'?`<button class="btn danger deactivate-admin" data-id="${esc(a.user_id)}">Deactivate</button>`:''}</div></span></div>`).join('')}</div>`:empty('No administrator roles found.');
    $('adminSessions').innerHTML=sessions.length?`<div class="data-list">${sessions.map(s=>`<div class="data-row"><strong>${esc(s.email||s.full_name||s.user_id)}<small class="muted" style="display:block">${esc(s.device_label||'Unknown device')} · ${esc(s.admin_role||'')}</small><small class="muted" style="display:block">${esc(s.user_agent||'')}</small></strong><span>${pill(s.is_active?'active':'inactive')}<div class="muted">${esc(fmtDate(s.last_seen_at,true))} ${s.is_current?'· Current session':''}</div></span></div>`).join('')}</div>`:empty('No registered sessions have been recorded.');
    document.querySelectorAll('.revoke-admin-sessions').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Revoke every registered admin-console session for this account?'))return;try{await rpc('admin_revoke_user_sessions',{p_user_id:b.dataset.id});toast('Admin sessions revoked.','success');await load();}catch(e){toast(errorText(e),'error');}}));
    document.querySelectorAll('.deactivate-admin').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Deactivate this admin role and revoke their registered console sessions?'))return;try{await rpc('admin_deactivate_admin',{p_user_id:b.dataset.id});toast('Administrator access deactivated.','success');await load();}catch(e){toast(errorText(e),'error');}}));
  };
  bindAction('adminRosterRefresh','click',()=>load().catch(e=>toast(errorText(e),'error')));bindAction('grantAdminForm','submit',async e=>{e.preventDefault();try{await rpc('admin_set_admin_role',{p_user_id:$('grantAdminId').value.trim(),p_role:$('grantAdminRole').value,p_active:$('grantAdminActive').value==='true'});toast('Administrator role updated.','success');$('grantAdminForm').reset();await load();}catch(err){toast(errorText(err),'error');}});await load();
}

async function viewAudit() {
  $('pageMount').innerHTML=pageHead('Accountability','Audit trail','Review administrator actions including account restrictions, support operations, moderation review, session revocation and financial review decisions.')+`<div class="panel"><div class="toolbar"><input class="input" id="auditSearch" placeholder="Filter loaded audit entries"><button class="btn primary" id="auditRefresh">Reload audit trail</button></div><div id="auditList">${empty('Loading audit trail…')}</div></div>`;
  const load=async()=>{const rows=await rpc('admin_recent_audit',{p_limit:200});state.auditRows=Array.isArray(rows)?rows:[];paintAuditTable(state.auditRows);};
  function paintAuditTable(rows){const term=$('auditSearch').value.trim().toLowerCase();const filtered=rows.filter(x=>JSON.stringify(x).toLowerCase().includes(term));$('auditList').innerHTML=filtered.length?`<div class="table-wrap"><table><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>${filtered.map(x=>`<tr><td>${esc(fmtDate(x.created_at,true))}</td><td>${esc(x.actor_email||x.actor_id||'—')}</td><td><b>${esc(x.action)}</b></td><td>${esc(x.target_email||x.target_label||x.target_user_id||'—')}</td><td><button class="btn audit-details" data-id="${esc(x.id)}">Details</button></td></tr>`).join('')}</tbody></table></div><div id="auditDetail"></div>`:empty('No audit entries match your search.');document.querySelectorAll('.audit-details').forEach(b=>b.addEventListener('click',()=>{const row=rows.find(x=>String(x.id)===b.dataset.id);$('auditDetail').innerHTML=`<pre class="details-pre">${esc(JSON.stringify(row,null,2))}</pre>`;}));}
  bindAction('auditRefresh','click',load);bindAction('auditSearch','input',()=>paintAuditTable(state.auditRows||[]));await load();
}

async function viewSecurity() {
  $('pageMount').innerHTML=pageHead('Security posture','Security','Review your own active administrator session, revoke other sessions for this account and inspect the platform’s control boundaries.')+`<div class="grid two"><div class="panel"><div class="panel-head"><h3>Current administrator session</h3><small>${esc(state.role||'')}</small></div><div class="data-list"><div class="data-row"><strong>Signed in as</strong><span>${esc(state.user?.email)}</span></div><div class="data-row"><strong>Browser</strong><span>${esc(navigator.userAgent.slice(0,120))}</span></div><div class="data-row"><strong>Session policy</strong><span>15-minute idle registration window</span></div><div class="data-row"><strong>Presence heartbeat</strong><span>Every 60 seconds</span></div></div><div class="actions"><button class="btn danger" id="revokeOwnOther">Sign out my other admin sessions</button><button class="btn" id="refreshOwnSession">Check current session</button></div><div id="securityStatus" class="status-line"></div></div><div class="panel"><div class="panel-head"><h3>Security controls</h3></div><div class="data-list"><div class="data-row"><strong>Admin role check</strong><span>${pill('server verified')}</span></div><div class="data-row"><strong>Session registration</strong><span>${pill('required')}</span></div><div class="data-row"><strong>Database access</strong><span>${pill('rpc protected')}</span></div><div class="data-row"><strong>Provider secrets</strong><span>${pill('edge function only')}</span></div><div class="data-row"><strong>Audit history</strong><span>${pill('enabled')}</span></div></div></div></div><div class="notice danger" style="margin-top:14px"><b>Important enforcement gap:</b> Supabase Auth bans prevent new sign-ins, but an already-issued access token may continue to be accepted by a table policy that does not inspect <span class="mono">profiles.account_status</span>. Before treating a user ban as instant, audit and update all protected RLS policies to reject inactive accounts. The admin UI cannot repair that across every table automatically.</div><div class="notice" style="margin-top:12px">The browser does not receive the Supabase service-role key, Paystack secret, Arkesel API key or LiveKit API secret. Privileged provider operations are routed through a server-side Edge Function.</div>`;
  bindAction('revokeOwnOther','click',async()=>{if(!confirm('Revoke all other registered admin sessions for your own account? This browser stays signed in.'))return;try{const res=await rpc('admin_revoke_other_sessions');$('securityStatus').textContent=`Revoked ${num(res.revoked_sessions)} other session(s).`;toast('Other admin sessions revoked.','success');}catch(e){toast(errorText(e),'error');}});
  bindAction('refreshOwnSession','click',async()=>{try{const res=await rpc('admin_touch_session');$('securityStatus').textContent=res.active?'Current administrator session is active.':'Session is not active.';}catch(e){$('securityStatus').textContent=errorText(e);}});
}

function globalBindings() {
  bindAction('themeToggle','click',()=>applyTheme(document.documentElement.dataset.theme==='light'?'dark':'light'));
  bindAction('refreshView','click',()=>renderView(state.view));
  $('pageMount')?.addEventListener('click',event=>{const button=event.target.closest('[data-open-view]');if(button)renderView(button.dataset.openView);});
  window.addEventListener('hashchange',()=>{const view=location.hash.replace('#','');if(view&&titles[view]&&view!==state.view)renderView(view,{noHistory:true});});
  db.auth.onAuthStateChange((event, session)=>{if(event==='SIGNED_OUT'&&!location.pathname.endsWith('login.html'))location.replace(LOGIN_URL);if(!session&&event==='TOKEN_REFRESHED')toast('Admin session needs renewed authentication.','error');});
}

async function boot() {
  applyTheme(document.documentElement.dataset.theme || 'dark');
  globalBindings();
  const ok=await authenticate(); if(!ok)return;
  const view=location.hash.replace('#','')||'overview';
  renderView(titles[view]?view:'overview');
}
boot().catch(error=>{console.error('Admin control centre could not start:',error);$('authMessage').textContent=`Admin control centre could not start: ${errorText(error)}`;});
