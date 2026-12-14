<script lang="ts">
	import { goto } from '$app/navigation';
	import RegisterForm from './RegisterForm.svelte';

	let { data, form } = $props();

	const minDate = $derived(`${data.group.year}-01-01`);
	const maxDate = $derived(data.today < `${data.group.year}-12-31` ? data.today : `${data.group.year}-12-31`);

	function go(d: string) {
		if (d) goto(`?date=${d}`);
	}
</script>

<h1>
	{data.group.name}
	<span class="muted type">{data.group.type === 'choir' ? 'Choir' : 'Class'}, {data.group.year}</span>
</h1>

<div class="row picker">
	<label>
		Recent
		<select value={data.recentDates.includes(data.date) ? data.date : ''} onchange={(e) => go(e.currentTarget.value)}>
			<option value="" disabled>Choose a date</option>
			{#each data.recentDates as d (d)}<option value={d}>{d}</option>{/each}
		</select>
	</label>
	<label>
		Other date
		<input type="date" min={minDate} max={maxDate} value={data.date} onchange={(e) => go(e.currentTarget.value)} />
	</label>
</div>

<p class="window">
	<strong>{data.date}</strong>
	{#if data.session && data.window}
		Session {data.window.startsAt}&ndash;{data.window.endsAt}
	{:else if data.window}
		Scheduled {data.window.startsAt}&ndash;{data.window.endsAt}
	{:else}
		<span class="muted">Extra session</span>
	{/if}
</p>

{#if data.blocked === 'future'}
	<p class="card">That is a future date. You can only take a register for today or earlier.</p>
{:else if data.blocked === 'outside_year'}
	<p class="card">That date is outside this group's year ({data.group.year}).</p>
{:else}
	{#key `${data.group.id}:${data.date}`}
		<RegisterForm view={data} {form} />
	{/key}
{/if}

<style>
	.type {
		font-size: 0.9rem;
		font-weight: 400;
		margin-left: 0.4rem;
	}
	.picker {
		margin-bottom: 0.5rem;
	}
	.window {
		margin: 0.5rem 0 1rem;
	}
</style>
