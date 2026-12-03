import { upload } from '@vercel/blob/client';

(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const state = { staff: [], session: null, admin: false, busy: false };
  const API = {
    async request(path, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (options.body && typeof options.body !== 'string') {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(options.body);
      }
      const response = await fetch(path, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
      const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error || 'REQUEST_FAILED');
        error.status = response.status;
        throw error;
      }
      return data;
    }
  };

  function setText(id, value) { if ($(id)) $(id).textContent = String(value || ''); }
  function setStaffStatus(message, isError = false) {
    const el = $('landingAuthStatus');
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('is-error', !!isError);
  }
  function setAdminStatus(message, isError = false) {
    const el = $('adminStatus');
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('is-error', !!isError);
  }
  function pinAccount() {
    const id = $('landingStaff')?.value || '';
    return state.staff.find(item => item.id === id) || null;
  }
  function updateLandingStaffMenu() {
    if (window.AppStaffConfig?.applyCentralStaff) window.AppStaffConfig.applyCentralStaff(state.staff);
    const fields = $('landingPinFields');
    const person = pinAccount();
    if (person) {
      $('landingStaff')?.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (fields) fields.hidden = true;
    setStaffStatus(state.staff.length ? '' : 'No staff accounts are set up yet. Ask Garry to import the staff names.', !state.staff.length);
  }

  async function loadStaff() {
    try {
      const result = await API.request('/api/auth/staff-list');
      state.staff = Array.isArray(result.staff) ? result.staff : [];
      updateLandingStaffMenu();
    } catch {
      state.staff = [];
      updateLandingStaffMenu();
      setStaffStatus('Sign-in service is unavailable. Connect to the internet or contact Admin.', true);
    }
  }

  async function loadSession() {
    try {
      const result = await API.request('/api/auth/session');
      state.session = result.authenticated ? result : null;
      state.admin = result.authenticated && result.role === 'admin';
      if (state.session?.role === 'staff') {
        const select = $('landingStaff');
        if (select && state.staff.some(item => item.id === state.session.staff.id)) {
          select.value = state.session.staff.id;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    } catch {
      state.session = null;
      state.admin = false;
    }
  }

  async function onStaffChange() {
    const person = pinAccount();
    const fields = $('landingPinFields');
    if (!person || !fields) {
      if (fields) fields.hidden = true;
      return;
    }
    fields.hidden = false;
    const existingSession = state.session?.role === 'staff' && state.session.staff?.id === person.id;
    $('landingPinLabel').innerHTML = person.pinSet ? 'Four digit PIN <span class="required">*</span>' : 'Create a four digit PIN <span class="required">*</span>';
    $('landingPin').value = '';
    $('landingPinConfirm').value = '';
    $('landingPinConfirmField').hidden = !!person.pinSet || existingSession;
    $('landingPin').autocomplete = person.pinSet ? 'current-password' : 'new-password';
    $('landingPin').placeholder = existingSession ? 'Signed in' : '4 digits';
    $('landingPin').disabled = !!existingSession;
    setStaffStatus(existingSession ? `Signed in as ${person.displayName}.` : person.pinSet ? 'Enter your PIN to sign in.' : 'Set your PIN the first time you use this account.');
    const value = document.querySelector('#landingStaffValue');
    if (value) value.textContent = person.displayName;
    const avatar = $('landingAvatar');
    if (avatar) { avatar.textContent = person.displayName.charAt(0).toUpperCase(); avatar.style.display = 'flex'; }
  }

  async function authenticateSelectedStaff() {
    const person = pinAccount();
    if (!person) { setStaffStatus('Choose an active staff account.', true); return false; }
    try {
      const session = await API.request('/api/auth/session');
      state.session = session.authenticated ? session : null;
      if (session.authenticated && session.role === 'staff' && session.staff?.id === person.id) return true;
    } catch { state.session = null; }
    const pin = String($('landingPin')?.value || '');
    if (!/^\d{4}$/.test(pin)) { setStaffStatus('Enter exactly four digits.', true); $('landingPin')?.focus(); return false; }
    let body;
    if (person.pinSet) body = { staffId: person.id, pin };
    else {
      const confirmPin = String($('landingPinConfirm')?.value || '');
      if (pin !== confirmPin) { setStaffStatus('The PIN entries do not match.', true); $('landingPinConfirm')?.focus(); return false; }
      body = { staffId: person.id, newPin: pin };
    }
    try {
      const result = await API.request('/api/auth/staff-login', { method: 'POST', body });
      state.session = { authenticated: true, role: 'staff', staff: result.staff };
      state.admin = false;
      person.pinSet = true;
      $('landingPin').value = '';
      $('landingPinConfirm').value = '';
      setStaffStatus(`Signed in as ${result.staff.displayName}.`);
      return true;
    } catch (error) {
      const message = error.message === 'RATE_LIMITED'
        ? 'Too many failed attempts. Try again in 15 minutes or ask Admin to reset the PIN.'
        : error.message === 'UNAUTHORIZED'
          ? 'The PIN is incorrect, or this account needs Admin setup.'
          : 'Sign-in failed. Check your connection and try again.';
      setStaffStatus(message, true);
      return false;
    }
  }

  function getSelectedStaffName() { return pinAccount()?.displayName || ''; }

  function openDialog(id) { const dialog = $(id); if (dialog) { dialog.hidden = false; document.body.classList.add('recovery-dialog-open'); } }
  function closeDialog(id) { const dialog = $(id); if (dialog) { dialog.hidden = true; document.body.classList.remove('recovery-dialog-open'); } }

  async function openAdmin() {
    openDialog('adminPanel');
    try {
      const session = await API.request('/api/auth/session');
      state.admin = !!(session.authenticated && session.role === 'admin');
      state.session = session.authenticated ? session : null;
    } catch { state.admin = false; }
    $('adminLoginForm').hidden = !!state.admin;
    $('adminDashboard').hidden = !state.admin;
    $('adminPassword').value = '';
    if (state.admin) await loadAdminData();
    else $('adminPassword').focus();
  }

  async function loadAdminData() {
    setAdminStatus('Loading administration data…');
    try {
      const [staffResult, recipientResult, packagesResult, gmailResult] = await Promise.all([
        API.request('/api/admin/staff'), API.request('/api/admin/recipients'),
        API.request('/api/admin/packages'), API.request('/api/admin/gmail-connect?action=status')
      ]);
      renderStaff(staffResult.staff || []);
      renderRecipients(recipientResult.recipients || []);
      renderPackages($('adminPackageList'), packagesResult.packages || [], true);
      setText('gmailConnectionStatus', gmailResult.connected ? `Connected as ${gmailResult.email}.` : 'Gmail is not connected.');
      $('gmailConnectButton').textContent = gmailResult.connected ? 'Reconnect repamplify@gmail.com' : 'Connect repamplify@gmail.com';
      setAdminStatus('Admin controls are ready.');
    } catch (error) {
      setAdminStatus(error.message === 'FORBIDDEN' || error.message === 'UNAUTHORIZED' ? 'Admin session expired. Sign in again.' : 'Could not load Admin data.', true);
    }
  }

  function listItem(title, detail) {
    const item = document.createElement('div');
    item.className = 'recovery-list-item';
    const text = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = detail;
    text.append(strong, small);
    item.append(text);
    return item;
  }

  function renderStaff(staff) {
    const list = $('adminStaffList');
    list.replaceChildren();
    for (const person of staff) {
      const item = listItem(person.displayName, `${person.active ? 'Active' : 'Inactive'} · ${person.pinSet ? 'PIN set' : 'PIN setup needed'}`);
      const actions = document.createElement('div');
      actions.className = 'recovery-actions';
      const rename = makeButton('Rename', 'staff-rename', person.id);
      const reset = makeButton('Reset PIN', 'staff-reset', person.id);
      const active = makeButton(person.active ? 'Deactivate' : 'Activate', 'staff-active', person.id);
      actions.append(rename, reset, active);
      item.append(actions);
      list.append(item);
    }
  }

  function renderRecipients(recipients) {
    const list = $('adminRecipientList');
    list.replaceChildren();
    for (const recipient of recipients) {
      if (!recipient.active) continue;
      const item = listItem(recipient.email, 'Appointment package recipient');
      item.append(makeButton('Remove', 'recipient-remove', recipient.id));
      list.append(item);
    }
  }

  function makeButton(label, action, id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn recovery-small-button';
    button.textContent = label;
    button.dataset.action = action;
    button.dataset.id = id;
    return button;
  }

  function formattedDate(value) {
    if (!value) return '';
    const parsed = new Date(value);
    return Number.isNaN(parsed.valueOf()) ? String(value) : new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
  }

  function renderPackages(container, packages, isAdmin) {
    container.replaceChildren();
    if (!packages.length) {
      const empty = document.createElement('p');
      empty.className = 'recovery-empty';
      empty.textContent = 'No stored document packages found.';
      container.append(empty);
      return;
    }
    for (const pkg of packages) {
      const item = document.createElement('article');
      item.className = 'recovery-package';
      item.dataset.id = pkg.id;
      const heading = document.createElement('strong');
      heading.textContent = [pkg.clientName, pkg.propertyAddress].filter(Boolean).join(' · ') || 'Appointment package';
      const details = document.createElement('p');
      details.textContent = `${pkg.staffName ? `${pkg.staffName} · ` : ''}${formattedDate(pkg.createdAt)} · Email: ${pkg.emailStatus}${pkg.emailError ? ` (${pkg.emailError.replace(/_/g, ' ')})` : ''}`;
      const expiry = document.createElement('small');
      expiry.textContent = `Cloud copy expires ${formattedDate(pkg.expiresAt)}`;
      const actions = document.createElement('div');
      actions.className = 'recovery-actions';
      actions.append(makeButton('Download PDF', 'package-download-pdf', pkg.id), makeButton('Download ZIP', 'package-download-zip', pkg.id));
      if (pkg.emailStatus !== 'sent') actions.append(makeButton('Retry email', 'package-send', pkg.id));
      else actions.append(makeButton('Resend email', 'package-send', pkg.id));
      if (isAdmin) actions.append(makeButton('Delete', 'package-delete', pkg.id));
      item.append(heading, details, expiry, actions);
      container.append(item);
    }
  }

  async function refreshStaffRecovery() {
    setText('recoveryStatus', 'Loading stored packages…');
    try {
      const result = await API.request('/api/admin/packages');
      renderPackages($('staffPackageList'), result.packages || [], false);
      setText('recoveryStatus', 'Your stored packages are available until their expiry date.');
    } catch {
      setText('recoveryStatus', 'Could not load packages. Check your connection or sign in again.');
    }
  }

  async function downloadFile(id, kind) {
    const response = await fetch(`/api/packages/${encodeURIComponent(id)}/download?kind=${kind}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('DOWNLOAD_FAILED');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = kind === 'pdf' ? 'appointment.pdf' : 'documents.zip';
    document.body.append(anchor);
    anchor.click();
    setTimeout(() => { URL.revokeObjectURL(url); anchor.remove(); }, 2000);
  }

  async function sendPackage(id, confirmed = false) {
    const result = await API.request(`/api/packages/${encodeURIComponent(id)}/send`, { method: 'POST', body: { resendConfirmed: confirmed } });
    return result;
  }

  async function handlePackageAction(event, isAdmin) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    try {
      if (action === 'package-download-pdf') await downloadFile(id, 'pdf');
      else if (action === 'package-download-zip') await downloadFile(id, 'zip');
      else if (action === 'package-send') {
        const confirmed = confirm('Send this stored PDF and ZIP package again?');
        if (!confirmed) return;
        const result = await sendPackage(id, true);
        setAdminStatus(result.status === 'sent' ? 'Package emailed successfully.' : `Email not sent: ${(result.reason || result.status).replace(/_/g, ' ')}.`);
      } else if (action === 'package-delete' && isAdmin) {
        if (!confirm('Permanently delete this stored PDF and ZIP package?')) return;
        await API.request('/api/admin/packages', { method: 'DELETE', body: { id } });
      }
      if (isAdmin) await loadAdminData(); else await refreshStaffRecovery();
    } catch {
      if (isAdmin) setAdminStatus('That package action could not be completed.', true);
      else setText('recoveryStatus', 'That package action could not be completed.');
    }
  }

  async function handleStaffAction(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    try {
      if (action === 'staff-reset') {
        if (!confirm('Reset this staff member’s PIN? They will set a new four digit PIN at their next sign-in.')) return;
        await API.request('/api/admin/staff', { method: 'PATCH', body: { action: 'reset-pin', id } });
      } else if (action === 'staff-active') {
        const active = button.textContent.trim() === 'Activate';
        await API.request('/api/admin/staff', { method: 'PATCH', body: { action: 'set-active', id, active } });
      } else if (action === 'staff-rename') {
        const current = button.closest('.recovery-list-item')?.querySelector('strong')?.textContent || '';
        const displayName = prompt('Enter the staff member’s name:', current);
        if (!displayName || !displayName.trim()) return;
        await API.request('/api/admin/staff', { method: 'PATCH', body: { action: 'rename', id, displayName: displayName.trim() } });
      }
      await loadAdminData();
      await loadStaff();
    } catch {
      setAdminStatus('The staff account change could not be completed.', true);
    }
  }

  async function importStaff() {
    const names = window.AppStaffConfig?.getConfiguredNames?.() || [];
    if (!names.length) { setAdminStatus('No local staff names were found. Add staff accounts below.', true); return; }
    if (!confirm(`Import ${names.length} staff names from this device into the central list?`)) return;
    try {
      await API.request('/api/admin/staff', { method: 'POST', body: { action: 'import', names } });
      await loadStaff();
      await loadAdminData();
    } catch { setAdminStatus('Could not import staff names.', true); }
  }

  async function addStaff() {
    const displayName = String($('newStaffName').value || '').trim();
    if (!displayName) return;
    try {
      await API.request('/api/admin/staff', { method: 'POST', body: { displayName } });
      $('newStaffName').value = '';
      await loadStaff();
      await loadAdminData();
    } catch { setAdminStatus('Could not add that staff account. Check for a duplicate name.', true); }
  }

  async function addRecipient() {
    const email = String($('newRecipientEmail').value || '').trim();
    if (!email) return;
    try {
      await API.request('/api/admin/recipients', { method: 'POST', body: { email } });
      $('newRecipientEmail').value = '';
      await loadAdminData();
    } catch { setAdminStatus('Could not add that email address.', true); }
  }

  async function changeStaffPin(event) {
    event.preventDefault();
    const currentPin = $('currentStaffPin').value;
    const newPin = $('newStaffPin').value;
    const confirmPin = $('confirmStaffPin').value;
    const status = $('staffPinChangeStatus');
    status.textContent = '';
    status.classList.remove('is-error');
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin) || newPin !== confirmPin) {
      status.textContent = 'Enter your current PIN and matching four digit new PINs.';
      status.classList.add('is-error');
      return;
    }
    try {
      await API.request('/api/auth/staff-pin', { method: 'POST', body: { currentPin, newPin } });
      $('staffPinChangeForm').reset();
      status.textContent = 'PIN changed.';
    } catch {
      status.textContent = 'PIN change failed. Check your current PIN and try again.';
      status.classList.add('is-error');
    }
  }

  async function loginAdmin(event) {
    event.preventDefault();
    $('adminLoginStatus').textContent = 'Signing in…';
    try {
      await API.request('/api/auth/admin-login', { method: 'POST', body: { email: $('adminEmail').value, password: $('adminPassword').value } });
      state.session = { authenticated: true, role: 'admin' };
      state.admin = true;
      $('adminPassword').value = '';
      $('adminLoginForm').hidden = true;
      $('adminDashboard').hidden = false;
      await loadAdminData();
    } catch (error) {
      $('adminLoginStatus').textContent = error.message === 'RATE_LIMITED' ? 'Too many attempts. Try again in 15 minutes.' : 'Admin sign-in failed.';
      $('adminLoginStatus').classList.add('is-error');
    }
  }

  async function logout() {
    try { await API.request('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* clear local state even if disconnected */ }
    state.session = null;
    state.admin = false;
    closeDialog('adminPanel');
    closeDialog('recoveryPanel');
    if ($('landingStaff')) $('landingStaff').value = '';
    if ($('landingPinFields')) $('landingPinFields').hidden = true;
    if ($('landingPin')) $('landingPin').disabled = false;
    if (window.showLandingScreen) window.showLandingScreen();
    else {
      $('landingScreen').style.display = '';
      $('mainApp').style.display = 'none';
    }
  }

  async function uploadAndSend({ pdf, pdfName, zip, zipName, clientName, property, date }) {
    try {
      const start = await API.request('/api/packages/start', {
        method: 'POST', body: {
          pdfBytes: pdf.size, zipBytes: zip.size, pdfName, zipName,
          clientLabel: clientName, propertyLabel: property, appointmentDate: date
        }
      });
      const [pdfBlob, zipBlob] = await Promise.all([
        upload(start.pdfPath, pdf, {
          access: 'private', handleUploadUrl: '/api/packages/upload-token',
          multipart: true,
          clientPayload: JSON.stringify({ packageId: start.packageId, kind: 'pdf' })
        }),
        upload(start.zipPath, zip, {
          access: 'private', handleUploadUrl: '/api/packages/upload-token',
          multipart: true,
          clientPayload: JSON.stringify({ packageId: start.packageId, kind: 'zip' })
        })
      ]);
      await API.request('/api/packages/finalize', { method: 'POST', body: { packageId: start.packageId, pdfUrl: pdfBlob.url, zipUrl: zipBlob.url } });
      const sent = await sendPackage(start.packageId, false);
      return { packageId: start.packageId, stored: true, status: sent.status, reason: sent.reason || '' };
    } catch {
      return { packageId: '', stored: false, status: 'not_stored', reason: 'retry_required' };
    }
  }

  async function retryEmail(id, resendConfirmed = false) {
    try { return await sendPackage(id, resendConfirmed); }
    catch (error) { return { packageId: id, status: 'failed', reason: error.message || 'send_failed' }; }
  }

  function bind() {
    document.addEventListener('change', event => { if (event.target?.id === 'landingStaff') onStaffChange(); });
    $('adminLoginTrigger')?.addEventListener('click', openAdmin);
    $('adminClose')?.addEventListener('click', () => closeDialog('adminPanel'));
    $('recoveryTop')?.addEventListener('click', async () => { openDialog('recoveryPanel'); await refreshStaffRecovery(); });
    $('recoveryClose')?.addEventListener('click', () => closeDialog('recoveryPanel'));
    $('adminLoginForm')?.addEventListener('submit', loginAdmin);
    $('adminLogout')?.addEventListener('click', logout);
    $('staffLogout')?.addEventListener('click', logout);
    $('staffPinChangeForm')?.addEventListener('submit', changeStaffPin);
    $('importStaffAccounts')?.addEventListener('click', importStaff);
    $('addStaffAccount')?.addEventListener('click', addStaff);
    $('addRecipient')?.addEventListener('click', addRecipient);
    $('gmailConnectButton')?.addEventListener('click', () => window.open('/api/admin/gmail-connect?action=connect', '_blank', 'noopener'));
    $('adminStaffList')?.addEventListener('click', handleStaffAction);
    $('adminPackageList')?.addEventListener('click', event => handlePackageAction(event, true));
    $('staffPackageList')?.addEventListener('click', event => handlePackageAction(event, false));
    $('adminPackageSearch')?.addEventListener('input', async () => {
      if (!state.admin) return;
      try {
        const search = encodeURIComponent($('adminPackageSearch').value.trim());
        const result = await API.request(`/api/admin/packages?q=${search}`);
        renderPackages($('adminPackageList'), result.packages || [], true);
      } catch { setAdminStatus('Package search failed.', true); }
    });
    window.addEventListener('focus', () => { if (state.admin && !$('adminPanel').hidden) loadAdminData(); });
  }

  bind();
  loadStaff().then(loadSession);
  window.DocumentRecovery = { authenticateSelectedStaff, getSelectedStaffName, uploadAndSend, retryEmail, logout };
})();
