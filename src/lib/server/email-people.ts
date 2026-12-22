// People with no GitHub account (PM70): invited by email, signed in by a link sent to their address.
// Whoever opens such a link is taken to be the person, so it goes only to the address, never to the
// admin who invited them or into a log. Opening one changes nothing, as mail scanners open links:
// the page has a button.
import { countEvent } from './events.ts';
import { createHash } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { BY_EMAIL_ROLES, type ProjectRole } from '#lib/core/access.ts';
import { emailProblem, inviteEmail, signInEmail } from '#lib/core/email.ts';
import { hasRoom } from '#lib/core/plans.ts';
import { problem, type Problem } from '#lib/core/problem.ts';
import { randomToken } from './crypto.ts';
import { change, write } from './actor.ts';
import { db } from './db.ts';
import { acceptIn, INVITATION_DAYS, invitationByToken, type Result } from './members.ts';
import { failed } from './ops.ts';
import { planOf, usageOf } from './plans.ts';
import { emailOn, EmailRefused, sendEmail } from './postmark.ts';

const SIGN_IN_MINUTES = 15;
/** Sign-in links one person can be sent in an hour, at least a minute apart. */
const LINKS_AN_HOUR = 5;
/** Invitations a team can email in a day: they go to people who haven't asked for anything. */
const INVITES_A_DAY = 10;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Whether people can sign in by email here: email is on. */
export async function emailPeopleOn(): Promise<boolean> {
	return emailOn();
}

/** Lets a team have such members, or stops it; stopping shuts out the ones it has at once. */
export async function setEmailMembers(
	tenantId: string,
	actorId: string,
	on: boolean
): Promise<void> {
	await change(async (tx) => {
		await tx`insert into tenant_setting (tenant_id, email_members) values (${tenantId}, ${on})
			on conflict (tenant_id) do update set email_members = excluded.email_members, deleted_at = null`;
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${tenantId}, ${actorId}, 'tenant.email_members', ${`tenant:${tenantId}`}, ${tx.json({ on })})`;
	});
}

/** Emails an invitation. Another open one to the same address is replaced. */
export async function inviteByEmail(
	team: { id: string; name: string; emailMembers?: boolean },
	actorId: string,
	raw: string,
	projectRoles: Record<string, ProjectRole>,
	origin: string
): Promise<Result> {
	if (!team.emailMembers || !(await emailPeopleOn()))
		return { ok: false, problem: problem('team.no_email_members') };
	const email = raw.trim();
	const bad = emailProblem(email);
	if (bad) return { ok: false, problem: bad };
	if (Object.values(projectRoles).some((r) => !BY_EMAIL_ROLES.includes(r)))
		return {
			ok: false,
			problem: problem('team.email_member_role')
		};
	const [already] = await db()`
		select 1 from tenant_membership m join account u on u.account_id = m.account_id and u.deleted_at is null
		where m.tenant_id = ${team.id} and m.deleted_at is null and lower(u.login_email) = ${email.toLowerCase()}`;
	if (already) return { ok: false, problem: problem('team.already_member_address') };

	const token = randomToken(32);
	const [plan, usage] = await Promise.all([planOf(team.id), usageOf(team.id)]);
	const made = await change(async (tx) => {
		// One at a time for the team, so that two can't both pass the limits.
		await tx`select 1 from tenant where tenant_id = ${team.id} for update`;
		const [n] = await tx<{ waiting: number; today: number }[]>`
			select count(*) filter (where accepted_at is null and revoked_at is null and expires_at > now()
					and lower(email) is distinct from ${email.toLowerCase()})::int as waiting,
				count(*) filter (where by_email and created_at > now() - interval '1 day')::int as today
			from invitation where tenant_id = ${team.id} and deleted_at is null`;
		if (!hasRoom(usage.members + n.waiting, plan.limits.members))
			return {
				ok: false,
				problem: problem('plan.member_limit', { limit: plan.limits.members ?? 0 })
			} as const;
		if (n.today >= INVITES_A_DAY)
			return {
				ok: false,
				problem: problem('invitation.daily_limit', { count: INVITES_A_DAY })
			} as const;
		await tx`update invitation set revoked_at = now(), email = null
			where tenant_id = ${team.id} and lower(email) = ${email.toLowerCase()} and accepted_at is null and revoked_at is null
				and deleted_at is null`;
		const [i] = await tx<{ id: string }[]>`
			insert into invitation (tenant_id, email, by_email, role, project_roles_json, token_hash, invited_by_account_id, expires_at)
			values (${team.id}, ${email}, true, 'member', ${tx.json(projectRoles)}, ${hash(token)}, ${actorId},
				now() + ${`${INVITATION_DAYS} days`}::interval) returning invitation_id as id`;
		// The log outlives the invitation, so it doesn't hold the address.
		await tx`insert into audit_entry (tenant_id, actor_account_id, action, target, data_json)
			values (${team.id}, ${actorId}, 'invitation.sent', ${`invitation:${i.id}`}, ${tx.json({ byEmail: true, role: 'member', projectRoles })})`;
		return { ok: true, id: String(i.id) } as const;
	});
	if (!made.ok) return made;
	try {
		await sendEmail(email, inviteEmail(team.name, `${origin}/invite/${token}`, origin), {
			kind: 'invitation',
			tenantId: team.id,
			invitationId: made.id
		});
	} catch (e) {
		await write`update invitation set revoked_at = now(), email = null where invitation_id = ${made.id}`;
		if (e instanceof EmailRefused && e.address)
			return { ok: false, problem: problem('invitation.address_refused') };
		await failed('email', { tenantId: team.id, trigger: 'invitation' }, e);
		return { ok: false, problem: problem('invitation.not_sent') };
	}
	return { ok: true };
}

/** Whether an emailed invitation is to someone who has signed in by email before. */
export async function knownByEmail(email: string): Promise<boolean> {
	const [u] =
		await db()`select 1 from account where lower(login_email) = ${email.toLowerCase()} and deleted_at is null`;
	return !!u;
}

class Refused extends Error {
	constructor(readonly problem: Problem) {
		super(problem.code);
	}
}

/** Accepts an emailed invitation as the person whose inbox its link was in, making their account if
 * they have none. Nothing is kept if they can't join. */
export async function acceptByEmail(
	token: string,
	name: string
): Promise<{ ok: true; userId: string } | { ok: false; problem: Problem }> {
	const i = await invitationByToken(token);
	if (!i?.email) return { ok: false, problem: problem('invitation.gone') };
	const email = i.email;
	try {
		const joined = await change(async (tx) => {
			let [u] = await tx<{ id: string; disabled_at: Date | null }[]>`
				select account_id as id, disabled_at from account
				where lower(login_email) = ${email.toLowerCase()} and deleted_at is null`;
			if (u?.disabled_at) throw new Refused(problem('account.disabled'));
			if (!u) {
				// Invisible and direction-changing characters could make a name read as another's.
				const called = name.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim();
				if (called.length < 2 || called.length > 80)
					throw new Refused(problem('account.name_length', { min: 2, max: 80 }));
				[u] = await tx<{ id: string; disabled_at: null }[]>`
					insert into account (login_email, name, platform_role) values (${email}, ${called}, 'none')
					on conflict (lower(login_email)) where deleted_at is null do nothing
					returning account_id as id, disabled_at`;
				// Accepted in another tab at the same moment.
				if (!u) throw new Refused(problem('invitation.just_accepted'));
			}
			const userId = String(u.id);
			const r = await acceptIn(
				tx as never,
				{ id: userId, githubId: null, loginEmail: email },
				i.id
			);
			if (!r.ok) throw new Refused(r.problem);
			return { ok: true, userId } as const;
		});
		await countEvent('team.joined', 'email');
		return joined;
	} catch (e) {
		if (e instanceof Refused) return { ok: false, problem: e.problem };
		throw e;
	}
}

/** Sends a sign-in link, if the address is somebody's. It never says whether it was, and the sending
 * happens afterwards, so neither the answer nor the time it takes tells. */
export async function requestSignIn(raw: string, next: string, origin: string): Promise<void> {
	const email = raw.trim();
	if (emailProblem(email) || !(await emailPeopleOn())) return;
	waitUntil(
		sendSignIn(email, next, origin).catch((e) => failed('email', { trigger: 'sign-in' }, e))
	);
}

export async function sendSignIn(email: string, next: string, origin: string): Promise<void> {
	const token = randomToken(32);
	const to = await change(async (tx) => {
		const [u] = await tx<{ id: string; login_email: string }[]>`
			select account_id as id, login_email from account
			where lower(login_email) = ${email.toLowerCase()} and disabled_at is null and deleted_at is null
			for update`;
		if (!u) return null;
		const [n] = await tx<{ hour: number; minute: number }[]>`
			select count(*)::int as hour,
				count(*) filter (where created_at > now() - interval '1 minute')::int as minute
			from sign_in_link where account_id = ${u.id} and created_at > now() - interval '1 hour'`;
		if (n.minute || n.hour >= LINKS_AN_HOUR) return null;
		await tx`insert into sign_in_link (token_hash, account_id, next, expires_at)
			values (${hash(token)}, ${u.id}, ${next}, now() + ${`${SIGN_IN_MINUTES} minutes`}::interval)`;
		return { email: u.login_email, userId: String(u.id) };
	});
	if (to)
		await sendEmail(to.email, signInEmail(`${origin}/signin/email/${token}`, SIGN_IN_MINUTES), {
			kind: 'sign_in',
			accountId: to.userId
		});
}

/** Whose sign-in link this is, if it still works. */
export async function readSignIn(token: string): Promise<{ name: string } | null> {
	if (!(await emailPeopleOn())) return null;
	const [r] = await db()<{ name: string }[]>`
		select u.name from sign_in_link l join account u on u.account_id = l.account_id and u.deleted_at is null
		where l.token_hash = ${hash(token)} and l.used_at is null and l.expires_at > now()
			and u.disabled_at is null`;
	return r ?? null;
}

/** Spends a sign-in link. The one statement both checks and marks it, so it works once. */
export async function useSignIn(
	token: string
): Promise<{ userId: string; next: string | null } | null> {
	if (!(await emailPeopleOn())) return null;
	const [r] = await db()<{ account_id: string; next: string | null }[]>`
		update sign_in_link l set used_at = now() from account u
		where l.token_hash = ${hash(token)} and l.used_at is null and l.expires_at > now()
			and u.account_id = l.account_id and u.disabled_at is null and u.deleted_at is null
		returning l.account_id, l.next`;
	if (!r) return null;
	await countEvent('sign_in.completed', 'email');
	return { userId: String(r.account_id), next: r.next };
}

/** For the cron: spent links go, and so do the addresses of invitations nobody accepted. */
export async function tidyEmailPeople(): Promise<void> {
	// Whether or not email is still on: what is kept must go either way.
	await db()`delete from sign_in_link where created_at < now() - interval '1 day'`;
	await write`update invitation set email = null where email is not null and expires_at < now()
		and deleted_at is null`;
}
