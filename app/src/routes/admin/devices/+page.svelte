<script lang="ts">
	import { enhance } from '$app/forms';

	let { data, form } = $props();
</script>

<h1>Devices</h1>
<p class="muted">
	Each tag reader uploads scans with its own token. Revoke a device to stop it uploading at once;
	creating and revoking are recorded in the audit log.
</p>

<h2>Add a device</h2>
<form method="POST" action="?/create" use:enhance class="card row">
	<label>Name <input name="name" maxlength="100" required /></label>
	<button class="primary" type="submit">Create</button>
	{#if form?.form === 'create' && form.error}
		<p class="error" role="status">{form.error}</p>
	{/if}
</form>

{#if form?.form === 'create' && form.token}
	<div class="card token" role="status">
		<p><strong>Token for {form.deviceName}</strong></p>
		<input readonly value={form.token} aria-label="Device token" onfocus={(e) => e.currentTarget.select()} />
		<p class="muted">Copy it now; it is not stored and cannot be shown again.</p>
	</div>
{/if}

<h2>Devices ({data.devices.length})</h2>
<div class="list">
	{#each data.devices as d (d.id)}
		<form method="POST" action="?/revoke" use:enhance class="card row" class:inactive={!!d.revokedAt}>
			<input type="hidden" name="id" value={d.id} />
			<div class="name">
				<strong>{d.name}</strong>
				<span class="muted">{d.revokedAt ? `revoked ${d.revokedAt.slice(0, 10)}` : `added ${d.createdAt.slice(0, 10)}`}</span>
			</div>
			{#if !d.revokedAt}
				<label class="check"><input type="checkbox" name="confirm" /> Confirm revoke</label>
				<button type="submit">Revoke</button>
			{/if}
			{#if form?.form === d.id}
				<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
			{/if}
		</form>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: 0.75rem;
	}
	.name {
		flex: 1 1 100%;
		overflow-wrap: anywhere;
	}
	.token input {
		width: 100%;
		font-family: monospace;
	}
	.check {
		flex-direction: row;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 44px;
	}
	.check input {
		min-height: auto;
	}
	.inactive {
		opacity: 0.7;
	}
	p {
		flex: 1 1 100%;
		margin: 0;
	}
</style>
