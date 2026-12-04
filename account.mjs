// Every game page loads this. Guests get nothing more unless accounts are turned on in
// account-config.mjs; even then nothing is sent anywhere until a player signs in.
import {ACCOUNTS} from './account-config.mjs';

if (ACCOUNTS.enabled && typeof document !== 'undefined') {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('./account.css?v=1', import.meta.url).href;
  document.head.append(style);
  import('./account-ui.mjs?v=1').then(({startAccounts}) => startAccounts(document, ACCOUNTS));
}
