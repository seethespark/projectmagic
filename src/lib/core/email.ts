// The emails Project Magic sends (PM44), as a subject, HTML and plain text. Titles and reasons come
// from repositories, so everything is escaped. Nothing in them is tracked, and there are no images.
// The words are the catalogue's (PM99): en-GB is the only locale, so no recipient has another.
import { m } from '#lib/paraglide/messages.js';
import { problem, type Problem } from './problem.ts';
import { splitSlots } from './words.ts';
import { kindWords, type DigestItem, type DigestProject } from './evidence.ts';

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

export function confirmEmail(login: string, url: string, origin: string): Email {
	const ask = m.email_confirm_ask({ who: `@${login}` });
	const ignore = m.email_confirm_ignore();
	const reply = m.email_no_reply();
	return {
		subject: m.email_confirm_subject(),
		html: page(
			`<p>${esc(ask)}</p><p>${link(url, m.email_confirm_link())}</p><p>${esc(m.email_confirm_works())}</p><p>${esc(ignore)}</p>`,
			`${esc(reply)} (${link(origin, new URL(origin).host)}).`
		),
		text: `${ask}\n\n${m.email_confirm_text_link()}\n${url}\n\n${ignore}\n\n${reply} (${origin}).\n`
	};
}

const about = (i: DigestItem) => {
	const age =
		i.days === null
			? ''
			: `, ${i.days === 0 ? m.email_digest_today() : m.email_digest_days({ days: i.days })}`;
	return `${kindWords(i.kind)}${age}`;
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
	const waiting = total ? m.email_digest_waiting({ count: total }) : null;
	const needs = notices.length ? m.email_digest_needs({ count: notices.length }) : null;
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
			html.push(`<li>${link(p.url, m.email_digest_more({ count: more }))}</li>`);
			text.push(`- ${m.email_digest_more({ count: more })}`);
		}
		html.push('</ul>');
	}
	const summary = needs && waiting ? m.email_digest_both({ needs, waiting }) : (needs ?? waiting)!;
	// The sentence is one message, with its two links where it says.
	const foot = splitSlots(m.email_digest_foot, ['stop', 'settings'])
		.map((part) =>
			'slot' in part
				? part.slot === 'stop'
					? link(links.unsubscribe, m.email_digest_stop_link())
					: link(links.settings, m.email_digest_settings_link())
				: esc(part.text)
		)
		.join('');
	const reply = m.email_no_reply();
	return {
		subject: m.email_digest_subject({ summary }),
		html: page(html.join(''), `${foot} ${esc(reply)}.`),
		text: `${text.join('\n')}\n\n${m.email_digest_why()}\n${m.email_digest_text_stop({ url: links.unsubscribe })}\n${m.email_digest_text_settings({ url: links.settings })}\n${reply}.\n`
	};
}

/** A sign-in link, for someone with no GitHub account (PM70). */
export function signInEmail(url: string, minutes: number): Email {
	const use = m.email_signin_use({ minutes });
	const ignore = m.email_signin_ignore();
	const reply = m.email_no_reply();
	return {
		subject: m.email_signin_subject(),
		html: page(
			`<p>${link(url, m.email_signin_link())}</p><p>${esc(use)}</p><p>${esc(ignore)}</p>`,
			`${esc(reply)}.`
		),
		text: `${m.email_signin_text_link()}\n${url}\n\n${use}\n\n${ignore}\n\n${reply}.\n`
	};
}

/** An invitation to a team (PM70). Anyone can name a team, and this goes to people who asked for
 * nothing, so a name a mail program might turn into a link is left out, and no name is in the subject. */
export function inviteEmail(team: string, url: string, origin: string): Email {
	const plain = /[/\\@]|\S[.:]\S/.test(team) ? null : team;
	const where = plain ? m.email_invite_named({ team: plain }) : m.email_invite_unnamed();
	const how = m.email_invite_how();
	const ignore = m.email_invite_ignore();
	const foot = splitSlots(m.email_invite_foot, ['site'])
		.map((part) => ('slot' in part ? link(origin, new URL(origin).host) : esc(part.text)))
		.join('');
	return {
		subject: m.email_invite_subject(),
		html: page(
			`<p>${esc(where)}</p><p>${link(url, m.email_invite_link())}</p><p>${esc(how)}</p><p>${esc(ignore)}</p>`,
			foot
		),
		text: `${where}\n\n${m.email_invite_text_link()}\n${url}\n\n${how}\n\n${ignore}\n\n${m.email_invite_foot({ site: origin })}\n`
	};
}
