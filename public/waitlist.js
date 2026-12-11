const form = document.querySelector('#signup');
const result = document.querySelector('#result');
const button = form.querySelector('button');
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = 'Joining…';
  result.textContent = '';
  try {
    const response = await fetch('/api/waitlist', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:form.elements.email.value,handle:form.elements.handle.value,idea:form.elements.idea.value}), signal:AbortSignal.timeout(15000)});
    const data = await response.json();
    if (!response.ok || data.joined !== true) throw Error(data.error || 'Please try again.');
    form.hidden = true;
    result.className = '';
    result.textContent = 'You’re on the Dinn waitlist.';
    result.tabIndex = -1;
    result.focus();
  } catch (error) {
    result.className = 'error';
    result.textContent = ['Enter a valid email address.','Enter a valid X handle.','Keep your answer within 500 characters.'].includes(error.message) ? error.message : 'We couldn’t confirm your signup. Please try again.';
  } finally {
    button.disabled = false;
    button.textContent = 'Join the waitlist';
  }
});