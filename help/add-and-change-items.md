# Add and change items

An item is a heading in your repository's `backlog.md`, with a line under it that says where it stands. You can change
it in Project Magic or in the file: both are the same thing.

## Add an item or a bug

1. Open the project and choose **Add item**, or **Add bug**.
2. Give it a title. Add anything the agent needs to know in the text.
3. Choose **Add**.

It is committed to the repository as you. A bug goes in `bugs.md` if the project has one.

You can also [raise one from Slack](slack.md#raise-an-item-from-slack).

## Change or reorder items

Open the item and choose **Edit**. To change what is worked on next, drag items in the *List*: the order is the
priority. On the *Board*, drag an item to another column to change its status.
*In progress* and *in review* come from branches and pull requests, so you can't drop one there.

You need to be an *editor* on the project. See [what each role can do](people.md#what-each-role-can-do).

## Backlog.md tasks

Where a project reads its tasks from a Backlog.md folder, you can change a task's title, status, assignees, priority,
labels and text, drag it between columns on the *Board*, and comment on it. Each change is committed to the task's own
file. The statuses are your team's. If the file changed while you had it open, you see both changes and choose.

To add a task, choose **Add item** on the *List*, or raise it from Slack. It gets the next number and your default
status, in a new file in `tasks/`.

To remove a task, open its edit form and choose **Remove**. As Backlog.md's archive does, this moves its file to
`archive/tasks/`, or to `completed/` if the task is done.

If two people add a task at the same moment, both can get the same number. Only one is then shown, with a warning. Change
the other file's id in the repository.

Order tasks in the repository. Finished tasks in the `completed` folder can't be changed here.

## Leave a comment for an agent

Write in **Comment for the agents** on the item's page, and choose **Comment**. It is added to the item, where the
agent working on it reads it. When the agent replies, the item says so until you mark the reply read.

## What the statuses mean

| Status | Meaning |
| --- | --- |
| todo | Nobody has started |
| in progress | An agent or a person is on it, usually with a branch |
| blocked | It can't go on until something happens. The item says what |
| in review | It has an open pull request |
| built | It is merged, and waits for a person to check it |
| done | A person accepted it |

Project Magic works the status out from the item, its branches and its pull requests, so it can be ahead of what the
file says.

## Save several edits together

Each edit is normally one commit. To hold them and save them as one, turn on **Batch edits** in your
[Settings](/settings). A bar on the project then counts what is unsaved. They are saved together after a quiet minute,
or when you choose **Save now**.
