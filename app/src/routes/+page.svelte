<script lang="ts">
	let { data } = $props();
</script>

<h1>Welcome{data.user?.displayName ? `, ${data.user.displayName}` : ''}</h1>

<div class="card">
	<p><a href="/register">Take a register</a> for your choir or class.</p>
	<p>See attendance <a href="/reports">reports</a> for your groups.</p>
	{#if data.user?.role === 'admin'}
		<p class="muted">
			As an admin you can manage learners under <a href="/admin/people">People</a>, set up groups, their teachers and weekly schedules under <a href="/admin/groups">Groups</a>, manage who may sign in under <a href="/admin/teachers">Teachers</a> and
			review every change under <a href="/admin/audit">Audit log</a>.
		</p>
	{/if}
</div>
