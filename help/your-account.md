# Your account and team

## Sign in

Choose **Sign in with GitHub**. If a team invited you by email, enter your address under *No GitHub account?* instead,
and open the link you are sent. It works once, for 15 minutes.

## Leave a team, or delete your account

Both are at the bottom of your [Settings](/settings). Deleting your account removes you from every team and erases your
stored GitHub sign-in. Your edits stay in the repositories. You can't delete it while you are a team's only admin.

## Let your coding agent read your projects

On plans that include it, [Settings → Agent access](/settings#agents) makes a token for an agent such as Claude Code.
Name it, choose **Make a token** and copy the command shown: the token is only shown once. The agent can then list your
team's projects, read an item with what it waits on and what waits on it, follow an epic across repositories and see
what is waiting on a person. It sees only what you can see, and it can't change anything.

A token lasts 90 days. Revoke it on the same screen; admins see and can revoke their team's tokens on
**Team → [Members](/tenant/members)**, and leaving the team revokes yours. You can have five at once. What the agent is
given goes to whatever model you run it with.

If an answer says to sign in again, your role comes from GitHub and hasn't been read for a day: sign in to Project
Magic.

## Plan and billing

Admins see the team's plan and its limits on **Team → [Plan & billing](/tenant/billing)**. If you have more projects than
your plan allows, choose which ones are kept up to date on **Team → [Installations](/tenant/installations)**.

## See who did what

**Team → [Audit](/tenant/audit)** lists invitations, role changes and other things admins did.

## Delete a team

Admins do this on **Team → [Delete team](/tenant/delete)**. Its projects and records are removed for good after 30 days.
Your repositories aren't touched.
