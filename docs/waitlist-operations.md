# Launch waitlist

Publish the signup link at /waitlist. Registrations use DATABASE_URL. Sign in with the Dinn operator account and open **Manage waitlist** in the profile menu. The server verifies a fresh Privy bearer token on each request and authorizes only the pinned operator ID. The /waitlist/admin bookmark opens the same signed-in workflow.

The tracker shows 25 registrations per page, newest first. One normalized email gets one entry. Handles are self-reported. Email ownership is unverified until the recipient responds or signs in with that address.

Leave DINN_VIP_DRAW_OPEN unset before launch. At launch set it to true, enter the number of invitations and confirm. This selects up to that many existing registrations at random and saves the result once. Later signups are outside this draw. Send invitations separately and verify the recipient before granting access. The draw itself sends no mail and grants no privileges.
