<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { clientAuth, exchangeForSession, rememberEmail } from '$lib/firebase-client';
	import { GoogleAuthProvider, signInWithPopup, sendSignInLinkToEmail } from 'firebase/auth';

	let { data } = $props();

	let email = $state('');
	let busy = $state(false);
	let message = $state<string | null>(null);
	let failure = $state<string | null>(null);

	async function withGoogle() {
		busy = true;
		failure = null;
		try {
			const auth = await clientAuth();
			await signInWithPopup(auth, new GoogleAuthProvider());
			await exchangeForSession(auth);
			await invalidateAll();
			await goto(data.next);
		} catch (e) {
			failure = e instanceof Error ? e.message : 'Sign-in failed';
		} finally {
			busy = false;
		}
	}

	async function withEmailLink(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		failure = null;
		message = null;
		try {
			const auth = await clientAuth();
			const finish = new URL('/login/finish', location.origin);
			finish.searchParams.set('next', data.next);
			await sendSignInLinkToEmail(auth, email.trim(), { url: finish.toString(), handleCodeInApp: true });
			rememberEmail(email.trim());
			message = `We sent a sign-in link to ${email.trim()}. Open it on this device.`;
		} catch (e) {
			failure = e instanceof Error ? e.message : 'Could not send the link';
		} finally {
			busy = false;
		}
	}
</script>

<div class="login">
	<h1>Sign in to EduQure</h1>

	<div class="card stack">
		<button class="primary" onclick={withGoogle} disabled={busy}>Sign in with Google</button>

		<p class="muted divider">or get a sign-in link by email</p>

		<form class="stack" onsubmit={withEmailLink}>
			<label>
				School email
				<input type="email" bind:value={email} required autocomplete="email" />
			</label>
			<button type="submit" disabled={busy || !email}>Email me a link</button>
		</form>

		{#if message}<p class="ok" role="status">{message}</p>{/if}
		{#if failure}<p class="error" role="alert">{failure}</p>{/if}
	</div>

	<p class="muted small">Only teachers added by an admin can sign in.</p>
</div>

<style>
	.login {
		max-width: 420px;
		margin: 2rem auto 0;
	}
	.stack {
		display: grid;
		gap: 0.75rem;
	}
	.divider {
		text-align: center;
		margin: 0.25rem 0;
		font-size: 0.9rem;
	}
	.small {
		font-size: 0.85rem;
	}
</style>
