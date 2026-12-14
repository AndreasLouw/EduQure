<script lang="ts">
	import { enhance } from '$app/forms';
	import { STATUSES, HW_CHECKED_FIELD, statusField, hwField } from '$lib/register-form';
	import type { RegisterView } from '$lib/server/repo/register';

	type Props = {
		view: RegisterView;
		form: { success?: string; error?: string } | null;
	};
	let { view, form }: Props = $props();

	const LABELS = { present: 'Present', excused: 'Excused', absent: 'Absent' } as const;

	// Local state is keyed by person ID and created fresh for every group/date
	// (the page wraps this component in {#key}), so nothing leaks between them.
	// svelte-ignore state_referenced_locally
	let choices = $state<Record<string, string>>(
		Object.fromEntries(view.rows.map((r) => [r.personId, r.status ?? '']))
	);
	// svelte-ignore state_referenced_locally
	let hw = $state<Record<string, boolean>>(
		Object.fromEntries(view.rows.map((r) => [r.personId, r.homeworkDone === true]))
	);
	// svelte-ignore state_referenced_locally
	let hwOn = $state(view.homeworkChecked);

	const isClass = $derived(view.group.type === 'class');
	const editable = $derived(view.rows.filter((r) => r.editable));
	const former = $derived(view.rows.filter((r) => !r.editable));
	const needsTimes = $derived(!view.session && !view.window);

	const unsaved = $derived(
		editable.filter((r) => {
			const choice = choices[r.personId];
			if (!choice) return false;
			const effective = isClass && hwOn && choice === 'present' ? hw[r.personId] : null;
			return choice !== r.status || effective !== r.homeworkDone;
		}).length
	);

	function markRestAbsent() {
		for (const r of editable) if (!choices[r.personId]) choices[r.personId] = 'absent';
	}
</script>

<form
	method="POST"
	action="?/save"
	use:enhance={() => async ({ update }) => {
		await update({ reset: false });
	}}
>
	<input type="hidden" name="date" value={view.date} />

	{#if needsTimes}
		<div class="card row">
			<label>Start <input type="time" name="startsAt" required /></label>
			<label>End <input type="time" name="endsAt" required /></label>
		</div>
	{/if}

	{#if isClass}
		<label class="switch card">
			<span>Homework checked today</span>
			<input type="checkbox" role="switch" name={HW_CHECKED_FIELD} bind:checked={hwOn} />
		</label>
	{/if}

	<div class="tools">
		<button type="button" onclick={markRestAbsent}>Mark the rest absent</button>
	</div>

	{#snippet person(r: (typeof view.rows)[number])}
		<fieldset class="card" disabled={!r.editable}>
			<legend>
				{r.surname}, {r.name}{r.grade !== null ? ` (Grade ${r.grade})` : ''}
				{#if r.source === 'tag' && r.timeIn}<span class="muted tag">tag {r.timeIn}</span>{/if}
			</legend>
			<div class="seg">
				{#each STATUSES as s (s)}
					<label class="opt" class:on={choices[r.personId] === s}>
						<input type="radio" name={statusField(r.personId)} value={s} bind:group={choices[r.personId]} />
						{LABELS[s]}
					</label>
				{/each}
			</div>
			{#if isClass && hwOn && choices[r.personId] === 'present'}
				<label class="hw">
					<input type="checkbox" name={hwField(r.personId)} bind:checked={hw[r.personId]} />
					Homework done
				</label>
			{/if}
		</fieldset>
	{/snippet}

	{#each editable as r (r.personId)}{@render person(r)}{:else}
		<p class="muted">There are no learners in this group yet.</p>
	{/each}

	{#if former.length}
		<h2>No longer in this group</h2>
		{#each former as r (r.personId)}{@render person(r)}{/each}
	{/if}

	<div class="bar">
		<span role="status" class:error={form?.error} class:ok={form?.success}>
			{form?.error ?? form?.success ?? (unsaved ? `${unsaved} unsaved` : '')}
		</span>
		<button class="primary" type="submit">Save</button>
	</div>
</form>

<style>
	form {
		display: grid;
		gap: 0.6rem;
		padding-bottom: 5rem;
	}
	fieldset {
		margin: 0;
		display: grid;
		gap: 0.5rem;
		min-width: 0;
	}
	legend {
		font-weight: 600;
		padding: 0 0.25rem;
	}
	.tag {
		font-weight: 400;
		font-size: 0.8rem;
		margin-left: 0.4rem;
	}
	.seg {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.4rem;
	}
	.opt {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text);
		font-size: 0.95rem;
		cursor: pointer;
	}
	.opt.on {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--accent-text);
	}
	.opt input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.opt:focus-within {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.hw,
	.switch {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 44px;
		color: var(--text);
		font-size: 1rem;
	}
	.switch {
		justify-content: space-between;
	}
	.hw input,
	.switch input {
		min-height: 24px;
		width: 24px;
		height: 24px;
	}
	.bar {
		position: fixed;
		inset: auto 0 0 0;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.6rem 16px;
		background: var(--surface);
		border-top: 1px solid var(--border);
	}
</style>
