import('/app.js').catch(() => {
  document.getElementById('session-loading').hidden = true;
  document.getElementById('auth-gate').hidden = false;
  document.getElementById('embedded-auth').hidden = true;
  document.getElementById('auth-recovery').hidden = false;
  document.getElementById('auth-recovery-message').textContent = 'Dinn could not finish loading. Check your connection and retry.';
  document.getElementById('auth-retry').onclick = () => location.reload();
});
