// The emails Project Magic sends (PM44), as a subject, HTML and plain text. Titles and reasons come
// from repositories, so everything is escaped. Nothing in them is tracked, and there are no images.
import { problem, type Problem } from './problem.ts';
import { KIND, type DigestItem, type DigestProject } from './evidence.ts';

export interface Email {
	subject: string;
	html: string;
	text: string;
}

/** Items listed for a project before "and N more". */
const MOST = 20;

const esc = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const link = (url: string, label: string) =>
	`<a href="${esc(url)}" style="color:#1d4ed8">${esc(label)}</a>`;

const page = (body: string, foot: string) =>
	`<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#fff;color:#1f2328;font:16px/1.5 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif"><div style="max-width:600px">${body}<p style="margin:32px 0 0;color:#59636e;font-size:13px">${foot}</p></div></body></html>`;

/** An address worth trying: one @, a dot after it, and nothing that could start another header or
 * recipient. Whether it is real is for the confirmation to find out. */
export function emailProblem(raw: string): Problem | null {
	const s = raw.trim();
	if (!s) return problem('email.address_missing');
	if (
		s.length > 254 ||
		!/^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@.,;:<>()[\]"\\]+$/.test(s)
	)
		return problem('email.address_invalid');
	return null;
}

const NO_REPLY = 'Replies to this address aren’t read. To reach us, use Feedback in Project Magic';

export function confirmEmail(login: string, url: string, origin: string): Email {
	const ask = `@${login} on Project Magic gave this address for a daily email of what is waiting on a person in their projects.`;
	const ignore =
		'If that wasn’t you, ignore this email: nothing more is sent unless the address is confirmed.';
	return {
		subject: 'Confirm your email address for Project Magic',
		html: page(
			`<p>${esc(ask)}</p><p>${link(url, 'Confirm this address')}</p><p>The link works for three days.</p><p>${esc(ignore)}</p>`,
			`${NO_REPLY} (${link(origin, new URL(origin).host)}).`
		),
		text: `${ask}\n\nConfirm this address (the link works for three days):\n${url}\n\n${ignore}\n\n${NO_REPLY} (${origin}).\n`
	};
}

const about = (i: DigestItem) => {
	const age = i.days === null ? '' : i.days === 0 ? ', today' : `, ${i.days}d`;
	return `${KIND[i.kind]}${age}`;
};
const why = (i: DigestItem) => (i.waiting && i.kind !== 'reply' ? i.waiting : null);

/** Something that needs this person, rather than an item waiting on whoever takes it (PM83). */
export interface Notice {
	title: string;
	/** What to do about it. */
	text: string;
	url: string;
}

/** The daily digest, or null when nothing waits and nothing needs them: an empty one is never sent. */
export function digestEmail(
	projects: DigestProject[],
	links: { settings: string; unsubscribe: string },
	notices: Notice[] = []
): Email | null {
	const some = projects.filter((p) => p.items.length);
	if (!some.length && !notices.length) return null;
	const total = some.reduce((n, p) => n + p.items.length, 0);
	const waiting = total
		? `${total} ${total === 1 ? 'item is' : 'items are'} waiting on a person`
		: null;
	const needs = notices.length
		? `${notices.length} ${notices.length === 1 ? 'thing needs' : 'things need'} you`
		: null;
	const html: string[] = [];
	const text: string[] = [];
	if (needs) {
		html.push(
			`<p style="font-size:18px"><b>${needs}</b></p><ul style="margin:0 0 24px;padding-left:20px">`
		);
		text.push(needs);
		for (const n of notices) {
			html.push(`<li style="margin:0 0 8px">${link(n.url, n.title)}<br>${esc(n.text)}</li>`);
			text.push(`- ${n.title}. ${n.text}`, `  ${n.url}`);
		}
		html.push('</ul>');
		if (waiting) text.push('');
	}
	if (waiting) {
		html.push(`<p style="font-size:18px"><b>${waiting}</b></p>`);
		text.push(waiting);
	}
	for (const p of some) {
		html.push(
			`<h2 style="font-size:16px;margin:24px 0 8px">${link(p.url, p.name)}</h2><ul style="margin:0;padding-left:20px">`
		);
		text.push('', `${p.name} (${p.url})`);
		for (const i of p.items.slice(0, MOST)) {
			const w = why(i);
			html.push(
				`<li style="margin:0 0 8px">${link(i.url, i.id)} ${esc(i.title)} <span style="color:#59636e">(${about(i)})</span>${w ? `<br>${esc(w)}` : ''}</li>`
			);
			text.push(`- ${i.id} ${i.title} (${about(i)})${w ? `: ${w}` : ''}`, `  ${i.url}`);
		}
		const more = p.items.length - MOST;
		if (more > 0) {
			html.push(`<li>${link(p.url, `and ${more} more`)}</li>`);
			text.push(`- and ${more} more`);
		}
		html.push('</ul>');
	}
	return {
		subject: `${[needs, waiting].filter(Boolean).join(', and ')} in Project Magic`,
		html: page(
			html.join(''),
			`You asked for this daily email. ${link(links.unsubscribe, 'Stop it')}, or change it in ${link(links.settings, 'your settings')}. ${NO_REPLY}.`
		),
		text: `${text.join('\n')}\n\nYou asked for this daily email.\nStop it: ${links.unsubscribe}\nYour settings: ${links.settings}\n${NO_REPLY}.\n`
	};
}

/** A sign-in link, for someone with no GitHub account (PM70). */
export function signInEmail(url: string, minutes: number): Email {
	const use = `It works once, for ${minutes} minutes.`;
	const ignore = 'If you didn’t ask to sign in, ignore this email: nobody can sign in without it.';
	return {
		subject: 'Your sign-in link for Project Magic',
		html: page(
			`<p>${link(url, 'Sign in to Project Magic')}</p><p>${esc(use)}</p><p>${esc(ignore)}</p>`,
			`${NO_REPLY}.`
		),
		text: `Sign in to Project Magic:\n${url}\n\n${use}\n\n${ignore}\n\n${NO_REPLY}.\n`
	};
}

/** An invitation to a team (PM70). Anyone can name a team, and this goes to people who asked for
 * nothing, so a name a mail program might turn into a link is left out, and no name is in the subject. */
export function inviteEmail(team: string, url: string, origin: string): Email {
	const plain = /[/\\@]|\S[.:]\S/.test(team) ? null : team;
	const what = plain
		? `You are invited to join the team “${plain}”`
		: 'You are invited to join a team';
	const where = `${what} on Project Magic, which shows what is planned, in progress and done in its projects.`;
	const how = 'You don’t need a GitHub account. The link works for 14 days.';
	const ignore = 'If you weren’t expecting this, ignore it: nothing happens unless you accept.';
	return {
		subject: 'You are invited to a team on Project Magic',
		html: page(
			`<p>${esc(where)}</p><p>${link(url, 'See the invitation')}</p><p>${esc(how)}</p><p>${esc(ignore)}</p>`,
			`Sent by ${link(origin, new URL(origin).host)} because a team’s admin typed this address. Replies aren’t read.`
		),
		text: `${where}\n\nSee the invitation:\n${url}\n\n${how}\n\n${ignore}\n\nSent by ${origin} because a team’s admin typed this address. Replies aren’t read.\n`
	};
}
