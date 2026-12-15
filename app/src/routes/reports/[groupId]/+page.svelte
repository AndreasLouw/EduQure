<script lang="ts">
	import { MARK_LABEL, YEARLY_SYMBOL } from '$lib/reports';

	let { data } = $props();
</script>

<h1>{data.group.name}: attendance {data.group.year}</h1>

<p class="muted">{data.dates.length} sessions held</p>
<p class="legend muted">✅ Present · 📝 Excused · ❌ Absent or not marked</p>
<p class="actions">
	<a href={`/reports/${data.group.id}/yearly.csv`} download>Download CSV</a>
	{#if data.group.type === 'class'}<a href={`/reports/${data.group.id}/homework`}>Homework</a>{/if}
	<a href="/reports">Back to reports</a>
</p>

{#if data.dates.length === 0}
	<p class="muted">No sessions recorded yet for this group.</p>
{:else if data.rows.length === 0}
	<p class="muted">This group has no members.</p>
{:else}
	<div class="table-wrap" data-sveltekit-preload-data="off">
		<table>
			<thead>
				<tr>
					<th scope="col" class="name">Name</th>
					{#each data.dates as d (d)}<th scope="col">{d}</th>{/each}
					<th scope="col">Total</th>
					<th scope="col">%</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rows as r (r.personId)}
					<tr>
						<th scope="row" class="name">
							<a href={`/reports/learners/${r.personId}?year=${data.group.year}`}>{r.name} {r.surname}</a>{#if !r.active}
								<span class="muted">(inactive)</span>{/if}
						</th>
						{#each r.marks as m, i (i)}
							<td title={MARK_LABEL[m]}>
								<span aria-hidden="true">{YEARLY_SYMBOL[m]}</span>
								<span class="visually-hidden">{MARK_LABEL[m]}</span>
							</td>
						{/each}
						<td>{r.present}</td>
						<td>{r.pct}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	.actions {
		display: flex;
		gap: 1rem;
	}
	.name {
		position: sticky;
		left: 0;
		background: var(--surface);
		white-space: nowrap;
	}
	td {
		white-space: nowrap;
	}
</style>
