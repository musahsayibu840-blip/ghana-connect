
"use strict";

/* =========================================
   GHANA CONNECT - UNREAD MESSAGE BADGE
========================================= */

(function () {

    const SUPABASE_URL =
        "https://icmoskjyhldsqcyxhxui.supabase.co";

    const SUPABASE_ANON_KEY =
        "sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO";

    let badgeClient = null;
    let badgeChannel = null;
    let badgeElement = null;
    let refreshTimer = null;

    function createBadge() {

        const messagesLink = document.querySelector(
            'a.sidebar-link[href="messages.html"]'
        );

        if (!messagesLink) return null;

        let badge = messagesLink.querySelector(
            ".messages-nav-badge"
        );

        if (!badge) {

            badge = document.createElement("span");

            badge.className = "messages-nav-badge";

            badge.hidden = true;

            badge.setAttribute(
                "aria-label",
                "Unread messages"
            );

            messagesLink.appendChild(badge);

        }

        return badge;

    }


    function addBadgeStyles() {

        if (document.getElementById("messagesBadgeStyles")) {
            return;
        }

        const style = document.createElement("style");

        style.id = "messagesBadgeStyles";

        style.textContent = `
            .messages-nav-badge {
                min-width: 19px;
                height: 19px;
                display: inline-grid;
                place-items: center;
                margin-left: auto;
                padding: 0 5px;
                border-radius: 20px;
                background: #f5c76b;
                color: #17120a;
                font-size: 9px;
                font-weight: 800;
                line-height: 1;
            }

            .messages-nav-badge[hidden] {
                display: none !important;
            }
        `;

        document.head.appendChild(style);

    }


    function displayCount(value) {

        if (!badgeElement) return;

        const count = Math.max(
            0,
            Number(value) || 0
        );

        badgeElement.textContent =
            count > 99 ? "99+" : String(count);

        badgeElement.hidden = count === 0;

        badgeElement.setAttribute(
            "aria-label",
            count + " unread messages"
        );

    }


    async function refreshBadge() {

        if (!badgeClient || !badgeElement) return;

        const {
            data,
            error
        } = await badgeClient.rpc(
            "get_unread_message_count"
        );

        if (error) {

            console.error(
                "Unread message counter:",
                error
            );

            return;

        }

        displayCount(data);

    }


    function scheduleRefresh() {

        clearTimeout(refreshTimer);

        refreshTimer = setTimeout(() => {
            refreshBadge();
        }, 400);

    }


    async function initialize() {

        try {

            badgeElement = createBadge();

            if (!badgeElement) return;

            addBadgeStyles();

            if (!window.supabase?.createClient) {
                console.warn("Supabase library is unavailable.");
                return;
            }

            badgeClient =
                window.ghanaConnectSupabase ||
                window.supabase.createClient(
                    SUPABASE_URL,
                    SUPABASE_ANON_KEY
                );

            // Publish the shared client so the dashboard and other page
            // modules reuse the same authenticated Supabase session.
            window.ghanaConnectSupabase = badgeClient;

            const {
                data,
                error
            } = await badgeClient.auth.getUser();

            if (error) throw error;

            const user = data?.user;

            if (!user) {
                displayCount(0);
                return;
            }

            // First unread count.

            await refreshBadge();

            // Listen for new messages and read-status changes.

            badgeChannel = badgeClient
                .channel("ghana-connect-message-badge-" + user.id)

                .on(
                    "postgres_changes",
                    {
                        event: "*",
                        schema: "public",
                        table: "messages"
                    },
                    scheduleRefresh
                )

                .on(
                    "postgres_changes",
                    {
                        event: "UPDATE",
                        schema: "public",
                        table: "conversation_members",
                        filter: "user_id=eq." + user.id
                    },
                    scheduleRefresh
                )

                .subscribe(status => {

                    console.log(
                        "Message badge connection:",
                        status
                    );

                    if (status === "SUBSCRIBED") {
                        scheduleRefresh();
                    }

                });


            // Refresh when the member returns to the page.

            document.addEventListener(
                "visibilitychange",
                () => {

                    if (!document.hidden) {
                        scheduleRefresh();
                    }

                }
            );

            window.addEventListener(
                "focus",
                scheduleRefresh
            );

        } catch (error) {

            console.error(
                "Message badge initialization:",
                error
            );

        }

    }


    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initialize,
            { once: true }
        );

    } else {

        initialize();

    }

})();
