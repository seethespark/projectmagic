# See how your projects are going

Where to find what waits on you, what is being worked on, and what has shipped.

## Find what waits on you

*[Overview](/)* has a card for each project, with what is in progress, blocked and built. *[Activity](/activity)* lists
what happened recently.

## Look at one project

| Tab | Shows |
| --- | --- |
| List | The backlog, in order of priority |
| Board | The same items by status |
| Epics | Larger pieces of work, and the items in each |
| Plan | The build plan, if the repository has one |
| Done | What has shipped |
| Delivery | How often you deploy, how long changes take, and how often they fail |
| Branches | What each active branch is working on |
| Docs | The project's documents |

A tab with nothing to show may be hidden.

Projects update within seconds of a push. If one looks out of date, choose **Refresh**.

Where a project's tasks come from a [Backlog.md](https://github.com/MrLesk/Backlog.md) folder, there is nothing to
add, edit, accept or drag here: change the tasks in the repository. Name a task in a pull request with
`Backlog: TASK-12`, or name its branch `tasks/task-12-search`, and the two are linked. A task changed on a branch is marked as differing
there, and choosing that **Branch** shows its version.

If `backlog.md` has items as well, it is used and the folder isn't, and the list says so.

## See a branch's version

On List or Board, choose a **Branch** to see the items and bugs as that branch's files have them, before its pull request
is merged. Items that aren't the same as main's are marked. You can only look: changes are made on main.

## Search, or ask a question

*[Search](/search)* finds ids, titles and text across your projects. *Ask* answers questions about them with an AI model,
if your team's plan and this copy of Project Magic have it.

An item with no status may show one marked *inferred*, which a model suggested. Hide these in your
[Settings](/settings).

## Get a daily email

In your [Settings](/settings#email), enter your address and confirm it with the link you are sent. You get an email on
mornings when something waits on a person. Turn it off there, or with the link in any of the emails.
