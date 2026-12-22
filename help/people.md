# Invite people

Team admins invite people and choose what each can do. All of this is under **Team** in the menu at the top right.

## Invite someone with a GitHub account

1. Open **Team → [Members](/tenant/members)**.
2. Enter their **GitHub login** and choose their role in the team.
3. Choose **Send invitation**, and send them the link it shows.

They can also just sign in and choose **Join**. An invitation lasts 14 days.

If *Joining by GitHub access* is on, anyone who signs in and can see one of your connected organisations on GitHub joins
without an invitation.

## Let someone without GitHub comment

Project managers, analysts and clients can join by email.

1. On **Team → [Members](/tenant/members)**, under *People without a GitHub account*, tick **Let this team have them** and
   save. If that isn't there, this copy of Project Magic doesn't send email.
2. Under *Someone without a GitHub account*, enter their email address.
3. For each project, choose *can look* or *can edit the backlog*. To comment, they need *can edit the backlog*.
4. Send the invitation. They open the link in the email, give their name and join.

They sign in from then on with a link sent to their address. They see only the projects you chose. Their comments and
edits are committed by Project Magic, with their name and never their address.

To let them accept work too, choose *editor, can accept* for them on **Team → [Access](/tenant/access)**.

## What each role can do

| Role on a project | Can |
| --- | --- |
| viewer | See everything in the project |
| editor | Also add and change items, comment, and accept work |
| maintainer | Also merge held edits |

A **team admin** is a maintainer on every project, and manages people, GitHub accounts, billing and settings.

Someone without a GitHub account can be at most an editor. They change the backlog and bugs, and not documents or the
plan.

## Choose where roles come from

On **Team → [Access](/tenant/access)**:

- **From GitHub:** a person's role follows their permission on the repository.
- **Managed here:** roles are only what you set, for people who have no access to the repository.

Whichever you choose, a role you set on a project beats it. GitHub still refuses a change that a person's own GitHub
account may not make.

## Remove someone

On **Members**, choose **Remove**. They lose access at once. What they wrote stays in the repository.
