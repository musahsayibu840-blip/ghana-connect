// Shared notification hooks. Module code uses AdminUtils.toast for user-visible success/error feedback.
window.AdminNotifications={success:m=>AdminUtils.toast(m,'success'),error:m=>AdminUtils.toast(m,'error'),info:m=>AdminUtils.toast(m,'info')};
