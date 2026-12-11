# Launch waitlist

Publish the signup link at /waitlist. Registrations use DATABASE_URL. Keep the team page at /waitlist/admin behind HTTPS. Set DINN_WAITLIST_ADMIN_PASSWORD to a unique generated secret in the host environment and use the username dinn. Leaving the password unset denies access.

The team page shows 25 registrations per page, selected recipients first. One normalized email gets one entry. Handles are self-reported. Email ownership is unverified until the recipient responds or signs in with that address.

Leave DINN_VIP_DRAW_OPEN unset before launch. At launch set it to true, enter the number of invitations and confirm. This selects up to that many existing registrations at random and saves the result once. Later signups are outside this draw. Send invitations separately and verify the recipient before granting access. The draw itself sends no mail and grants no privileges.
