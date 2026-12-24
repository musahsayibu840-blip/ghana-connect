(function(){
 const all=['overview','members','content-reports','communities','dating-messaging','live-stories','events-payouts','businesses','ai-assistant','premium-billing','support-inbox','help-centre','support-team','support-settings','crm-overview','crm-customers','crm-events','crm-campaigns','crm-templates','crm-automations','crm-reports','crm-consent','integrations','storage-data','admin-access','audit-trail','security'];
 const crm=['crm-overview','crm-customers','crm-events','crm-campaigns','crm-templates','crm-automations','crm-reports','crm-consent'];
 const map={owner:all,super_admin:all,moderator:['overview','members','content-reports','communities','dating-messaging','live-stories','businesses','integrations','storage-data','audit-trail','security'],support:['overview','members','support-inbox','help-centre','support-team','support-settings','integrations','audit-trail','security'],finance:['overview','events-payouts','premium-billing','integrations','storage-data','audit-trail','security']};
 const roleActions={manage_status:['owner','super_admin'],review_reports:['owner','super_admin','moderator'],support_manage:['owner','super_admin','support'],manage_admins:['owner'],manage_finance:['owner','super_admin','finance'],manage_billing:['owner','super_admin','finance'],send_test_sms:['owner','super_admin'],verify_payment:['owner','super_admin','finance']};
 const role=()=>window.AdminApp?.identity?.role||null;
 function can(action){return (roleActions[action]||[]).includes(role());}
 function canOpen(page){return (map[role()]||['overview','security']).includes(page);}
 window.AdminApp=window.AdminApp||{};Object.assign(window.AdminApp,{allowedPages:map,can,canOpen});
})();
