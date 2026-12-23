<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import PublicPage from '#lib/components/PublicPage.svelte';
	import { CONTACT } from '#lib/site.ts';
</script>

<svelte:head>
	<title>{m.ui_privacy_title()}</title>
	<meta name="description" content={m.ui_privacy_description()} />
</svelte:head>

<PublicPage>
	<article class="prose">
		<h1>{m.ui_privacy_privacy_policy()}</h1>
		<p class="muted">{m.ui_privacy_last_updated_23_december_2026()}</p>

		<h2>{m.ui_privacy_who_we_are()}</h2>
		<p>
			{#snippet contactLink()}<a href="mailto:{CONTACT}">{CONTACT}</a>{/snippet}<Words
				message={m.ui_privacy_the_hosted_project_magic_service}
				parts={{ link: contactLink }}
			/>
		</p>
		<p>{m.ui_privacy_project_magic_is_also_open()}</p>

		<h2>{m.ui_privacy_what_we_collect()}</h2>
		<ul>
			<li>
				{#snippet yourGithubAccountName()}<strong>{m.ui_privacy_your_github_account()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_when_you_sign_in_with}
					parts={{ name: yourGithubAccountName }}
				/>
			</li>
			<li>
				{#snippet yourTeamsName()}<strong>{m.ui_privacy_your_teams()}</strong>{/snippet}<Words
					message={m.ui_privacy_the_teams_you_belong_to}
					parts={{ name: yourTeamsName }}
				/>
			</li>
			<li>
				{#snippet theRepositoriesYouConnectName()}<strong
						>{m.ui_privacy_the_repositories_you_connect()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_the_backlog_bugs_plan_epics}
					parts={{ name: theRepositoriesYouConnectName }}
				/>
			</li>
			<li>
				{#snippet whatYouDoHereName()}<strong>{m.ui_privacy_what_you_do_here()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_the_edits_and_comments_you}
					parts={{ name: whatYouDoHereName }}
				/>
			</li>
			<li>
				{#snippet ifYouHaveNoGithubName()}<strong>{m.ui_privacy_if_you_have_no_github()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_and_a_team_invites_you}
					parts={{ name: ifYouHaveNoGithubName }}
				/>
			</li>
			<li>
				{#snippet yourEmailAddressName()}<strong>{m.ui_privacy_your_email_address()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_only_if_you_give_one}
					parts={{ name: yourEmailAddressName }}
				/>
			</li>
			<li>
				{#snippet aTeamsSlackWebhookName()}<strong>{m.ui_privacy_a_teams_slack_webhook()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_encrypted_if_a_team_admin}
					parts={{ name: aTeamsSlackWebhookName }}
				/>
			</li>
			<li>
				{#snippet yourSlackAccountsIdName()}<strong>{m.ui_privacy_your_slack_accounts_id()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_in_a_workspace_only_if}
					parts={{ name: yourSlackAccountsIdName }}
				/>
			</li>
			<li>
				{#snippet faultRecordsName()}<strong>{m.ui_privacy_fault_records()}</strong>{/snippet}<Words
					message={m.ui_privacy_when_something_fails_the_page}
					parts={{ name: faultRecordsName }}
				/>
			</li>
		</ul>
		<p>{m.ui_privacy_we_dont_collect_payment_details()}</p>

		<h2>{m.ui_privacy_cookies()}</h2>
		<p>{m.ui_privacy_two_cookies_both_needed_for()}</p>

		<h2>{m.ui_privacy_why_and_on_what_basis()}</h2>
		<ul>
			<li>
				{#snippet toProvideTheServiceYouName()}<strong
						>{m.ui_privacy_to_provide_the_service_you()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_performing_our_contract_with_you}
					parts={{ name: toProvideTheServiceYouName }}
				/>
			</li>
			<li>
				{#snippet toKeepItSecureAndName()}<strong>{m.ui_privacy_to_keep_it_secure_and()}</strong
					>{/snippet}<Words
					message={m.ui_privacy_our_legitimate_interests_fault_records}
					parts={{ name: toKeepItSecureAndName }}
				/>
			</li>
		</ul>
		<p>{m.ui_privacy_we_dont_sell_personal_data()}</p>

		<h2>{m.ui_privacy_who_else_handles_it()}</h2>
		<ul>
			<li>
				{#snippet githubName()}<strong>{m.ui_privacy_github()}</strong>{/snippet}<Words
					message={m.ui_privacy_sign_in_and_the_source}
					parts={{ name: githubName }}
				/>
			</li>
			<li>
				{#snippet vercelName()}<strong>{m.ui_privacy_vercel()}</strong>{/snippet}<Words
					message={m.ui_privacy_hosts_the_service_and_keeps}
					parts={{ name: vercelName }}
				/>
			</li>
			<li>
				{#snippet neonName()}<strong>{m.ui_privacy_neon()}</strong>{/snippet}<Words
					message={m.ui_privacy_the_database_in_london}
					parts={{ name: neonName }}
				/>
			</li>
			<li>
				{#snippet ollamaName()}<strong>{m.ui_privacy_ollama()}</strong
					>{/snippet}{#snippet askScreen()}<em>{m.ui_privacy_ask()}</em>{/snippet}<Words
					message={m.ui_privacy_its_hosted_models_answer_and}
					parts={{ name: ollamaName, screen: askScreen }}
				/>
			</li>
			<li>
				{#snippet slackName()}<strong>{m.ui_privacy_slack()}</strong>{/snippet}<Words
					message={m.ui_privacy_only_if_a_team_admin}
					parts={{ name: slackName }}
				/>
			</li>
			<li>
				{#snippet postmarkName()}<strong>{m.ui_privacy_postmark()}</strong>{/snippet}<Words
					message={m.ui_privacy_sends_our_email_only_if}
					parts={{ name: postmarkName }}
				/>
			</li>
		</ul>
		<p>{m.ui_privacy_some_of_these_process_data()}</p>

		<h2>{m.ui_privacy_ai()}</h2>
		<p>
			{#snippet projectmagicYmlCode()}<code>{m.ui_privacy_projectmagic_yml()}</code
				>{/snippet}{#snippet inferenceFalseCode()}<code>{m.ui_privacy_inference_false()}</code
				>{/snippet}{#snippet settingsScreen()}<em>{m.ui_privacy_settings()}</em
				>{/snippet}{#snippet askScreen2()}<em>{m.ui_privacy_ask()}</em>{/snippet}<Words
				message={m.ui_privacy_a_project_can_turn_status}
				parts={{
					code: projectmagicYmlCode,
					code2: inferenceFalseCode,
					screen: settingsScreen,
					screen2: askScreen2
				}}
			/>
		</p>

		<p>{m.ui_privacy_what_your_agent_reads()}</p>

		<h2>{m.ui_privacy_how_long_we_keep_it()}</h2>
		<ul>
			<li>{m.ui_privacy_repository_content_is_a_cache()}</li>
			<li>
				{#snippet settingsScreen2()}<em>{m.ui_privacy_settings()}</em>{/snippet}<Words
					message={m.ui_privacy_your_email_address_until_you}
					parts={{ screen: settingsScreen2 }}
				/>
			</li>
			<li>{m.ui_privacy_our_own_automated_agents_can()}</li>
			<li>{m.ui_privacy_agent_requests_are_kept()}</li>
			<li>{m.ui_privacy_fault_and_background_job_records()}</li>
			<li>{m.ui_privacy_a_record_of_each_email()}</li>
			<li>{m.ui_privacy_a_deleted_team_with_its()}</li>
			<li>
				{#snippet settingsDeleteYourAccountScreen()}<em
						>{m.ui_privacy_settings_delete_your_account()}</em
					>{/snippet}<Words
					message={m.ui_privacy_deleting_your_account_signs_you}
					parts={{ screen: settingsDeleteYourAccountScreen }}
				/>
			</li>
		</ul>

		<h2>{m.ui_privacy_your_rights()}</h2>
		<p>
			{#snippet contactLink2()}<a href="mailto:{CONTACT}">{CONTACT}</a
				>{/snippet}{#snippet icoOrgUkLink()}<a href="https://ico.org.uk/make-a-complaint/"
					>{m.ui_privacy_ico_org_uk()}</a
				>{/snippet}<Words
				message={m.ui_privacy_you_can_ask_for_a}
				parts={{ link: contactLink2, link2: icoOrgUkLink }}
			/>
		</p>

		<h2>{m.ui_privacy_children()}</h2>
		<p>{m.ui_privacy_project_magic_needs_a_github()}</p>

		<h2>{m.ui_privacy_changes()}</h2>
		<p>{m.ui_privacy_when_this_policy_changes_the()}</p>
	</article>
</PublicPage>

<style>
	.prose {
		max-width: 44rem;
		padding: 2rem 0 3rem;
	}
	.prose h1 {
		font-size: clamp(32px, 4vw, 44px);
		margin-bottom: 0.4rem;
	}
	.prose h2 {
		font-size: 24px;
		margin: 2rem 0 0.5rem;
	}
	.prose p,
	.prose li {
		font: 17px/1.65 var(--serif);
		color: var(--text-2);
	}
	.prose li {
		margin-bottom: 0.5rem;
	}
	.prose ul {
		padding-left: 1.2rem;
	}
</style>
