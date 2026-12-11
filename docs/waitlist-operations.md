# Launch waitlist

Publish the signup link at /waitlist. Registrations use DATABASE_URL. Sign in with the Dinn operator account and open **Manage waitlist** in the profile menu. The server verifies a fresh Privy bearer token on each request and authorizes only the pinned operator ID. The /waitlist/admin bookmark opens the same signed-in workflow.

The tracker shows 25 registrations per page, newest first. One normalized email gets one entry. Handles are self-reported. Email ownership is unverified until the recipient responds or signs in with that address.

When VIP launches, set DINN_VIP_SELECTION_OPEN=true. Read the answers in Manage waitlist and select individual members. Selection records a timestamp; send invitations separately and verify the recipient before granting access.

Earlier registrations keep their place. Public resubmission never edits an existing entry. For an existing member who wants to add an answer, verify ownership by email before the team updates their registration.
