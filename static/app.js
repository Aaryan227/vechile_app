// Automatically unwrap standardized API response envelope for frontend UI operations
const _originalResponseJson = Response.prototype.json;
Response.prototype.json = async function() {
  const result = await _originalResponseJson.call(this);
  if (result && typeof result === 'object' && 'success' in result && 'statusCode' in result && 'data' in result) {
    if (result.success) {
      if (result.data !== undefined && result.data !== null) {
        const data = result.data;
        if (typeof data === 'object' && !Array.isArray(data)) {
          if (!('success' in data)) data.success = result.success;
          if (!('statusCode' in data)) data.statusCode = result.statusCode;
          if (!('code' in data)) data.code = result.code;
          if (!('message' in data)) data.message = result.message;
        }
        return data;
      }
      return result.data;
    }
  }
  return result;
};

const API_BASE = '/api/v1';

let state = {
  token: localStorage.getItem('access_token') || null,
  user: null,
  vehicles: [],
  firms: [],
  routePoints: [],
  financialsPreset: 'this_month'
};

const DOCUMENT_TYPE_LABELS = {
  'RC': 'RC',
  'INSURANCE': 'Insurance',
  'PERMIT': 'Permit',
  'NATIONAL_PERMIT': 'National Permit',
  'FITNESS': 'Fitness Certificate',
  'PUC': 'PUC',
  'EXPLOSIVE_LICENSE': 'Explosive License / Authorization',
  'EXPLOSIVE_VEHICLE_CERTIFICATE': 'Explosive Vehicle Certificate',
  'PESO_CERTIFICATE': 'PESO-related Certificate',
  'SAFETY_CERTIFICATE': 'Safety Certificate',
  'OTHER_CERTIFICATE': 'Other Required Certificate',
  'OTHER': 'Other Required Certificate'
};

function formatDocumentType(type) {
  return DOCUMENT_TYPE_LABELS[type] || type;
}

const TAX_TYPE_LABELS = {
  'ROAD_TAX': 'Road Tax',
  'MOTOR_VEHICLE_TAX': 'Motor Vehicle Tax',
  'ADDITIONAL_MOTOR_VEHICLE_TAX': 'Additional Motor Vehicle Tax',
  'STATE_VEHICLE_TAX': 'State Vehicle Tax',
  'DANDA_TAX': 'Danda Tax',
  'GREEN_TAX': 'Green Tax',
  'OTHER_TAX': 'Other Tax'
};

function formatTaxType(type) {
  return TAX_TYPE_LABELS[type] || (type ? type.replace(/_/g, ' ') : '');
}

document.addEventListener('DOMContentLoaded', () => {
  // Set default dates
  const todayStr = new Date().toISOString().split('T')[0];
  const dateInput = document.getElementById('tanker-date');
  if (dateInput) dateInput.value = todayStr;

  const expDateInput = document.getElementById('exp-date');
  if (expDateInput) expDateInput.value = todayStr;

  // Initialize Financials date range preset
  setFinancialPreset('this_month', false);

  if (state.token) {
    fetchCurrentUser();
  } else {
    showSection('auth');
  }
});

// Toast notification
function showToast(message, type = 'info', duration = null) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerText = message;
  container.appendChild(toast);

  const timeoutMs = duration || (type === 'warning' ? 7000 : 4000);
  setTimeout(() => {
    toast.remove();
  }, timeoutMs);
}

// Authentication
function switchAuthTab(tab) {
  const formLogin = document.getElementById('form-login');
  const formRegister = document.getElementById('form-register');
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');
  const authSubtitle = document.getElementById('auth-subtitle');

  if (tab === 'login') {
    formLogin.style.display = 'block';
    formRegister.style.display = 'none';
    tabLogin.classList.add('active');
    tabRegister.classList.remove('active');
    if (authSubtitle) authSubtitle.innerText = 'Sign in to access vehicle fleet management & tanker daily reports';
  } else {
    formLogin.style.display = 'none';
    formRegister.style.display = 'block';
    tabLogin.classList.remove('active');
    tabRegister.classList.add('active');
    if (authSubtitle) authSubtitle.innerText = 'Register a new account as Master or Admin';
    toggleAdminCodeInput();
  }
}

function toggleAdminCodeInput() {
  const roleSelect = document.getElementById('reg-role');
  const help = document.getElementById('txt-access-code-help');
  const input = document.getElementById('reg-admin-code');
  if (!roleSelect) return;

  if (input) {
    input.type = 'password';
    input.placeholder = '••••••••••••';
  }

  if (roleSelect.value === 'master') {
    if (help) help.innerText = 'Enter authorized Master security access code';
  } else {
    if (help) help.innerText = 'Enter authorized Admin security access code';
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const rawPhone = document.getElementById('reg-phone').value.trim();
  const phone = rawPhone.length > 0 ? rawPhone : null;
  const password = document.getElementById('reg-password').value;
  const role = document.getElementById('reg-role').value;
  const access_code = document.getElementById('reg-admin-code').value.trim();

  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        email,
        phone,
        password,
        role,
        access_code,
        admin_access_code: access_code
      })
    });

    if (!res.ok) {
      const err = await res.json();
      let msg = 'Registration failed';
      if (typeof err.detail === 'string') {
        msg = err.detail;
      } else if (Array.isArray(err.detail)) {
        msg = err.detail.map(d => d.msg || d.message || JSON.stringify(d)).join(', ');
      }
      throw new Error(msg);
    }

    showToast('Account registered successfully! Signing in...', 'success');

    document.getElementById('login-email').value = email;
    document.getElementById('login-password').value = password;
    switchAuthTab('login');

    const loginRes = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    if (loginRes.ok) {
      const data = await loginRes.json();
      state.token = data.access_token;
      localStorage.setItem('access_token', state.token);
      await fetchCurrentUser();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}


async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Login failed');
    }

    const data = await res.json();
    state.token = data.access_token;
    localStorage.setItem('access_token', state.token);
    showToast('Signed in successfully', 'success');
    await fetchCurrentUser();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function fetchCurrentUser() {
  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      handleLogout();
      return;
    }

    state.user = await res.json();
    updateUserUI();
    await Promise.all([loadFirms(), loadRoutePoints()]);
    if (state.user.role === 'admin') {
      switchTab('dashboard');
    } else {
      switchTab('vehicles');
    }
  } catch (err) {
    handleLogout();
  }
}

function updateUserUI() {
  const navLinks = document.getElementById('nav-links');
  const userInfo = document.getElementById('user-info');
  const btnLogout = document.getElementById('btn-logout');
  const btnChangePassword = document.getElementById('btn-change-password');
  const userNameDisplay = document.getElementById('user-name-display');
  const userRoleBadge = document.getElementById('user-role-badge');
  const btnAddVehicle = document.getElementById('btn-add-vehicle-toggle');

  if (state.user) {
    navLinks.style.display = 'flex';
    userInfo.style.display = 'flex';
    if (btnLogout) btnLogout.style.display = 'block';
    if (btnChangePassword) btnChangePassword.style.display = 'block';

    userNameDisplay.innerText = state.user.name;
    const isMaster = state.user.role === 'master';
    const isAdmin = state.user.role === 'admin';

    userRoleBadge.innerText = isMaster ? 'MASTER' : 'ADMIN (AUDITOR)';
    userRoleBadge.className = isMaster ? 'badge badge-primary' : 'badge badge-warning';

    const navDashboard = document.getElementById('nav-item-dashboard');
    const btnManageFirms = document.getElementById('btn-manage-firms');
    const btnToggleAddExpense = document.getElementById('btn-toggle-add-expense');
    const btnAddTax = document.getElementById('btn-add-tax-toggle');
    const btnExportTax = document.getElementById('btn-export-tax-excel');
    const btnAddCharge = document.getElementById('btn-add-charge-toggle');
    const btnAddChallan = document.getElementById('btn-add-challan-toggle');
    const btnSaveFastag = document.getElementById('btn-save-fastag');
    const cardUploadDoc = document.getElementById('card-upload-doc');
    const panelReuploadRequests = document.getElementById('panel-admin-reupload-requests');
    const cardTankerForm = document.getElementById('card-tanker-form');

    if (navDashboard) navDashboard.style.display = 'inline-block';
    if (btnExportTax) btnExportTax.style.display = 'inline-flex';

    if (isMaster) {
      if (btnManageFirms) btnManageFirms.style.display = 'inline-flex';
      if (btnAddVehicle) btnAddVehicle.style.display = 'inline-flex';
      if (btnToggleAddExpense) btnToggleAddExpense.style.display = 'inline-flex';
      if (btnAddTax) btnAddTax.style.display = 'inline-flex';
      if (btnAddCharge) btnAddCharge.style.display = 'inline-flex';
      if (btnAddChallan) btnAddChallan.style.display = 'inline-flex';
      if (btnSaveFastag) btnSaveFastag.style.display = 'inline-block';
      if (cardUploadDoc) cardUploadDoc.style.display = 'block';
      if (panelReuploadRequests) panelReuploadRequests.style.display = 'none';
      if (cardTankerForm) cardTankerForm.style.display = 'block';
    } else {
      // Admin: Monitor & Approver Mode
      if (btnManageFirms) btnManageFirms.style.display = 'none';
      if (btnAddVehicle) btnAddVehicle.style.display = 'none';
      if (btnToggleAddExpense) btnToggleAddExpense.style.display = 'none';
      if (btnAddTax) btnAddTax.style.display = 'none';
      if (btnAddCharge) btnAddCharge.style.display = 'none';
      if (btnAddChallan) btnAddChallan.style.display = 'none';
      if (btnSaveFastag) btnSaveFastag.style.display = 'none';
      if (cardUploadDoc) cardUploadDoc.style.display = 'none';
      if (panelReuploadRequests) panelReuploadRequests.style.display = 'block';
      if (cardTankerForm) cardTankerForm.style.display = 'none';
    }
  }
}

function handleLogout() {
  state.token = null;
  state.user = null;
  localStorage.removeItem('access_token');
  document.getElementById('nav-links').style.display = 'none';
  document.getElementById('user-info').style.display = 'none';
  if (document.getElementById('btn-logout')) document.getElementById('btn-logout').style.display = 'none';
  if (document.getElementById('btn-change-password')) document.getElementById('btn-change-password').style.display = 'none';
  showSection('auth');
  showToast('Logged out', 'info');
}

// Navigation Tab Switching
function switchTab(tabId) {
  document.querySelectorAll('.nav-link').forEach(link => {
    if (link.getAttribute('data-tab') === tabId) {
      link.classList.add('active');
    } else {
      link.classList.remove('active');
    }
  });

  showSection(tabId);

  if (tabId === 'dashboard') loadDashboardMetrics();
  if (tabId === 'vehicles') { loadFirms(); loadVehicles(); }
  if (tabId === 'documents') loadDocuments();
  if (tabId === 'taxes') loadTaxes();
  if (tabId === 'tanker-reports') { loadRoutePoints(); loadTankerReports(); loadTankerPumpSuggestions(); loadTankerRateMatrix(); }
  if (tabId === 'financials') { loadFirms(); loadVehicles(); loadFinancials(); }
}

function showSection(sectionId) {
  document.querySelectorAll('.section').forEach(sec => sec.classList.remove('active'));
  const target = document.getElementById(`section-${sectionId}`);
  if (target) target.classList.add('active');
}

// Dashboard Metrics
async function loadDashboardMetrics() {
  try {
    const res = await fetch(`${API_BASE}/admin/dashboard`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    const data = await res.json();
    document.getElementById('metric-total-vehicles').innerText = data.total_vehicles;
    if (document.getElementById('metric-pending-reuploads')) {
      document.getElementById('metric-pending-reuploads').innerText = data.pending_reupload_requests || 0;
    }
    document.getElementById('metric-expired-docs').innerText = data.expired_documents;
    document.getElementById('metric-expiring-docs').innerText = data.documents_expiring_soon;
    document.getElementById('metric-monthly-freight').innerText = `₹${data.total_freight_this_month.toLocaleString()}`;

    if (document.getElementById('metric-active-taxes')) document.getElementById('metric-active-taxes').innerText = data.active_taxes || 0;
    if (document.getElementById('metric-due-soon-taxes')) document.getElementById('metric-due-soon-taxes').innerText = data.taxes_due_soon || 0;
    if (document.getElementById('metric-overdue-taxes')) document.getElementById('metric-overdue-taxes').innerText = data.taxes_overdue || 0;

    // Load Expiry Alerts list
    const resExp = await fetch(`${API_BASE}/documents/expiring-soon?days=30`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (resExp.ok) {
      const expiringDocs = await resExp.json();
      const tbody = document.getElementById('tbody-expiry-alerts');
      if (expiringDocs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--color-success);">✓ All vehicle documents are up to date!</td></tr>`;
      } else {
        tbody.innerHTML = expiringDocs.map(d => `
          <tr>
            <td><strong>Vehicle #${d.vehicle_id}</strong></td>
            <td><strong>${formatDocumentType(d.document_type)}</strong></td>
            <td>${d.document_number || 'N/A'}</td>
            <td>${d.expiry_date}</td>
            <td><span class="badge badge-${d.status.toLowerCase()}">${d.status}</span></td>
          </tr>
        `).join('');
      }
    }
  } catch (err) {
    console.error('Failed to load dashboard metrics', err);
  }
}

// Vehicle Management
async function loadVehicles() {
  try {
    const firmFilter = document.getElementById('filter-vehicle-firm');
    const firmId = firmFilter ? firmFilter.value : '';
    let url = `${API_BASE}/vehicles`;
    if (firmId) {
      url += `?firm_id=${firmId}`;
    }
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    state.vehicles = await res.json();
    renderVehiclesTable();
    populateVehicleDropdowns();
  } catch (err) {
    console.error('Failed to load vehicles', err);
  }
}

function renderVehiclesTable() {
  const tbody = document.getElementById('tbody-vehicles');
  const isMaster = state.user && state.user.role === 'master';

  if (!state.vehicles || state.vehicles.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--color-text-muted);">No vehicles recorded yet. ${isMaster ? "Click '+ Add Vehicle' to start." : ''}</td></tr>`;
    return;
  }

  tbody.innerHTML = state.vehicles.map(v => `
    <tr>
      <td><strong>${v.vehicle_number}</strong></td>
      <td><span class="badge badge-info">${v.firm_name || 'N/A'}</span></td>
      <td>${v.vehicle_class}</td>
      <td>${v.make || ''} ${v.model || ''}</td>
      <td>${v.chassis_number || 'N/A'}</td>
      <td><span class="badge badge-${v.status.toLowerCase()}">${v.status}</span></td>
      <td>
        <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
          <button class="btn btn-secondary btn-sm" onclick="selectVehicleDocs(${v.id})">Docs</button>
          <button class="btn btn-secondary btn-sm" onclick="selectVehicleTaxes(${v.id})">Tax & Charges</button>
          ${isMaster ? `<button class="btn btn-danger btn-sm" onclick="handleDeleteVehicle(${v.id})">Delete</button>` : ''}
        </div>
      </td>
    </tr>
  `).join('');
}

function populateVehicleDropdowns() {
  const docSelect = document.getElementById('doc-vehicle-id');
  const tankerSelect = document.getElementById('tanker-vehicle-id');
  const taxSelect = document.getElementById('tax-vehicle-id');
  const expSelect = document.getElementById('exp-vehicle-id');
  const finFilterVehicle = document.getElementById('fin-filter-vehicle');

  const optionsHTML = `<option value="">-- Choose Vehicle --</option>` +
    state.vehicles.map(v => `<option value="${v.id}">${v.vehicle_number} (${v.firm_name || v.vehicle_class})</option>`).join('');

  if (docSelect) {
    const prev = docSelect.value;
    docSelect.innerHTML = optionsHTML;
    if (prev) docSelect.value = prev;
  }
  if (tankerSelect) {
    const prev = tankerSelect.value;
    tankerSelect.innerHTML = optionsHTML;
    if (prev) tankerSelect.value = prev;
  }
  if (taxSelect) {
    const prev = taxSelect.value;
    taxSelect.innerHTML = optionsHTML;
    if (prev) taxSelect.value = prev;
  }
  if (expSelect) {
    const prev = expSelect.value;
    expSelect.innerHTML = optionsHTML;
    if (prev) expSelect.value = prev;
  }
  if (finFilterVehicle) {
    const currentVal = finFilterVehicle.value;
    finFilterVehicle.innerHTML = `<option value="">All Vehicles</option>` +
      state.vehicles.map(v => `<option value="${v.id}">${v.vehicle_number} (${v.firm_name || v.vehicle_class})</option>`).join('');
    finFilterVehicle.value = currentVal;
  }
}

function toggleAddVehicleForm() {
  const form = document.getElementById('card-add-vehicle');
  if (!form) return;
  const isHidden = form.style.display === 'none';
  form.style.display = isHidden ? 'block' : 'none';

  if (isHidden) {
    populateFirmDropdowns();
  }
}

async function handleCreateVehicle(e) {
  e.preventDefault();
  const firmSelect = document.getElementById('veh-firm-id');
  const firmId = firmSelect ? parseInt(firmSelect.value) : NaN;

  if (!firmId || isNaN(firmId)) {
    showToast('Firm selection is compulsory. Please select or register a firm first.', 'error');
    return;
  }

  const payload = {
    firm_id: firmId,
    vehicle_number: document.getElementById('veh-number').value.trim().toUpperCase(),
    vehicle_class: document.getElementById('veh-class').value,
    make: document.getElementById('veh-make').value.trim(),
    model: document.getElementById('veh-model').value.trim(),
    chassis_number: document.getElementById('veh-chassis').value.trim(),
    engine_number: document.getElementById('veh-engine').value.trim(),
    status: 'ACTIVE'
  };

  try {
    const res = await fetch(`${API_BASE}/vehicles`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to create vehicle');
    }

    showToast('Vehicle registered successfully', 'success');
    document.getElementById('form-add-vehicle').reset();
    toggleAddVehicleForm();
    await loadVehicles();
    await loadFirms(); // refresh vehicle count in firm management
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteVehicle(vehicleId) {
  if (!confirm('Are you sure you want to delete this vehicle? All linked documents, taxes, and logs will be removed.')) return;

  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to delete vehicle');
    }

    showToast('Vehicle deleted successfully', 'info');
    await loadVehicles();
    await loadFirms();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Documents Management
async function loadDocuments() {
  if (state.vehicles.length === 0) await loadVehicles();
  
  const sel = document.getElementById('doc-vehicle-id');
  if (!sel) return;

  // Auto-select the first available vehicle if none is selected
  if (!sel.value && state.vehicles.length > 0) {
    sel.value = state.vehicles[0].id;
  }

  const vehicleId = sel.value;
  if (!vehicleId) return;

  if (state.user && state.user.role === 'admin') {
    loadPendingReuploadRequests();
  }

  const filterType = document.getElementById('filter-doc-type')?.value || '';
  const queryParam = filterType ? `?document_type=${encodeURIComponent(filterType)}` : '';

  try {
    const res = await fetch(`${API_BASE}/documents/vehicle/${vehicleId}${queryParam}`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const errorMsg = err.detail || 'Failed to load documents for this vehicle.';
      const tbody = document.getElementById('tbody-documents');
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--color-error);">${errorMsg}</td></tr>`;
      return;
    }

    const docs = await res.json();
    renderDocumentsTable(docs);
  } catch (err) {
    console.error(err);
  }
}

async function loadPendingReuploadRequests() {
  const tbody = document.getElementById('tbody-reupload-requests');
  const badge = document.getElementById('badge-reupload-count');
  if (!tbody) return;

  try {
    const res = await fetch(`${API_BASE}/documents/reupload-requests`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    const requests = await res.json();
    if (badge) badge.innerText = `${requests.length} Pending`;

    if (requests.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--color-text-muted);">No pending re-upload requests</td></tr>`;
      return;
    }

    tbody.innerHTML = requests.map(d => `
      <tr>
        <td><strong>${d.vehicle_number || '#' + d.vehicle_id}</strong></td>
        <td><span class="badge badge-info">${formatDocumentType(d.document_type)}</span></td>
        <td>${d.document_number || 'N/A'}</td>
        <td>${d.expiry_date}</td>
        <td><em style="color: var(--color-warning);">${d.reupload_reason || 'No reason specified'}</em></td>
        <td>
          <a href="${d.file_url}?token=${encodeURIComponent(state.token)}" target="_blank" class="btn btn-secondary btn-sm">📄 View</a>
        </td>
        <td>
          <div style="display: flex; gap: 0.35rem;">
            <button class="btn btn-sm btn-accent" onclick="handleApproveReupload(${d.id})">✓ Approve</button>
            <button class="btn btn-sm btn-danger" onclick="handleRejectReupload(${d.id})">✕ Reject</button>
          </div>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    console.error('Failed to load pending reupload requests', err);
  }
}

function selectVehicleDocs(vehicleId) {
  switchTab('documents');
  const sel = document.getElementById('doc-vehicle-id');
  if (sel) {
    sel.value = vehicleId;
    loadDocuments();
  }
}

function renderDocumentsTable(docs) {
  const tbody = document.getElementById('tbody-documents');
  if (!docs || docs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--color-text-muted);">No documents uploaded for this vehicle yet.</td></tr>`;
    return;
  }

  const isMaster = state.user && state.user.role === 'master';
  const isAdmin = state.user && state.user.role === 'admin';

  tbody.innerHTML = docs.map(d => {
    // Determine Re-upload status badge
    let reuploadBadge = '<span class="badge badge-pending">Locked</span>';
    if (d.can_reupload) {
      reuploadBadge = '<span class="badge badge-success">Approved (Unlocked)</span>';
    } else if (d.reupload_requested) {
      const reasonText = d.reupload_reason ? ` (${d.reupload_reason})` : '';
      reuploadBadge = `<span class="badge badge-warning" title="Requested: ${d.reupload_reason || 'No reason'}">Requested${reasonText}</span>`;
    }

    // Action buttons based on role
    let actionButtons = '';
    if (isMaster) {
      if (d.can_reupload) {
        actionButtons += `<span style="font-size: 0.75rem; color: var(--color-success); font-weight: 600;">Unlocked (Upload file above)</span>`;
      } else if (d.reupload_requested) {
        actionButtons += `<span style="font-size: 0.75rem; color: var(--color-warning);">Awaiting Admin Approval</span>`;
      } else {
        actionButtons += `<button class="btn btn-secondary btn-sm" onclick="openRequestReuploadModal(${d.id}, '${d.document_type}', '${d.document_number || ''}')">📋 Request Re-upload</button>`;
      }
      actionButtons += `<button class="btn btn-danger btn-sm" onclick="handleDeleteDocument(${d.id})">Delete</button>`;
    } else if (isAdmin) {
      if (d.reupload_requested) {
        actionButtons += `<button class="btn btn-accent btn-sm" onclick="handleApproveReupload(${d.id})">✓ Approve</button> <button class="btn btn-danger btn-sm" onclick="handleRejectReupload(${d.id})">✕ Reject</button>`;
      } else {
        actionButtons += `<span style="font-size: 0.75rem; color: var(--color-text-muted);">Monitor Mode</span>`;
      }
    }

    return `
      <tr>
        <td>#${d.vehicle_id}</td>
        <td><strong>${formatDocumentType(d.document_type)}</strong></td>
        <td>${d.document_number || 'N/A'}</td>
        <td>${d.expiry_date}</td>
        <td><span class="badge badge-${d.status.toLowerCase()}">${d.status}</span></td>
        <td>${reuploadBadge}</td>
        <td>
          <a href="${d.file_url}?token=${encodeURIComponent(state.token)}" target="_blank" class="btn btn-secondary btn-sm">📄 View File</a>
        </td>
        <td>
          <div style="display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap;">
            ${actionButtons}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function handleDocumentUpload(e) {
  e.preventDefault();
  const formData = new FormData();
  formData.append('vehicle_id', document.getElementById('doc-vehicle-id').value);
  formData.append('document_type', document.getElementById('doc-type').value);
  formData.append('document_number', document.getElementById('doc-number').value);
  formData.append('expiry_date', document.getElementById('doc-expiry-date').value);
  formData.append('file', document.getElementById('doc-file').files[0]);

  try {
    const res = await fetch(`${API_BASE}/documents/upload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.token}` },
      body: formData
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Document upload failed');
    }

    showToast('Document uploaded successfully', 'success');
    document.getElementById('form-upload-doc').reset();
    loadDocuments();
    loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteDocument(docId) {
  if (!confirm('Are you sure you want to delete this document?')) return;
  try {
    const res = await fetch(`${API_BASE}/documents/${docId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) throw new Error('Failed to delete document');
    showToast('Document deleted', 'info');
    loadDocuments();
    loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Master Re-upload Modal Handlers
function openRequestReuploadModal(docId, docType, docNum) {
  document.getElementById('req-reupload-doc-id').value = docId;
  document.getElementById('req-reupload-doc-info').value = `${formatDocumentType(docType)} (${docNum || 'No doc number'})`;
  document.getElementById('req-reupload-reason').value = '';
  document.getElementById('modal-request-reupload').classList.add('active');
}

function closeRequestReuploadModal() {
  const modal = document.getElementById('modal-request-reupload');
  if (modal) modal.classList.remove('active');
}

async function handleRequestReuploadSubmit(e) {
  e.preventDefault();
  const docId = document.getElementById('req-reupload-doc-id').value;
  const reason = document.getElementById('req-reupload-reason').value;

  try {
    const res = await fetch(`${API_BASE}/documents/${docId}/request-reupload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify({ reason: reason })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to submit re-upload request');
    }

    showToast('Re-upload request sent to Admin for approval!', 'success');
    closeRequestReuploadModal();
    loadDocuments();
    loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Admin Document Approval / Rejection Handlers
async function handleApproveReupload(docId) {
  try {
    const res = await fetch(`${API_BASE}/documents/${docId}/allow-reupload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to approve re-upload request');
    }

    showToast('Re-upload permission granted to Master!', 'success');
    loadDocuments();
    loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleRejectReupload(docId) {
  try {
    const res = await fetch(`${API_BASE}/documents/${docId}/reject-reupload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to reject re-upload request');
    }

    showToast('Re-upload request rejected', 'info');
    loadDocuments();
    loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}


// Tanker Daily Report Calculations & Logic
async function loadTankerRateMatrix() {
  if (state.user?.role !== 'master') return;
  try {
    const response = await fetch(`${API_BASE}/tanker-reports/rate-matrix`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (!response.ok) throw new Error('Could not load the KL rate matrix');
    state.tankerRateBands = await response.json();
    calculateFreightAndHSD();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function addTankerRateBand(band = {}) {
  const row = document.getElementById('tanker-rate-bands').insertRow();
  row.innerHTML = `
    <td><select class="form-control"><option>BFDZ</option><option>FDZ</option></select></td>
    <td><input class="form-control" type="number" min="0.000001" step="any" aria-label="Minimum KL" required></td>
    <td><input class="form-control" type="number" min="0.000001" step="any" aria-label="Maximum KL"></td>
    <td><input class="form-control" type="number" min="0.000001" step="any" aria-label="Rate" required></td>
    <td><button type="button" class="btn btn-secondary" onclick="this.closest('tr').remove()">Remove</button></td>`;
  const fields = row.querySelectorAll('select, input');
  [band.category || 'BFDZ', band.min_kl ?? '', band.max_kl ?? '', band.rate ?? '']
    .forEach((value, index) => { fields[index].value = value; });
}

async function openTankerRateMatrix() {
  await loadTankerRateMatrix();
  if (!state.tankerRateBands) return;
  document.getElementById('tanker-rate-bands').replaceChildren();
  state.tankerRateBands.forEach(band => addTankerRateBand(band));
  document.getElementById('tanker-rate-matrix').showModal();
}

async function saveTankerRateMatrix(event) {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  const bands = Array.from(document.querySelectorAll('#tanker-rate-bands tr'), row => {
    const [category, min, max, rate] = row.querySelectorAll('select, input');
    return { category: category.value, min_kl: Number(min.value), max_kl: max.value ? Number(max.value) : null, rate: Number(rate.value) };
  });
  button.disabled = true;
  try {
    const response = await fetch(`${API_BASE}/tanker-reports/rate-matrix`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(bands)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not save rates');
    state.tankerRateBands = data;
    document.getElementById('tanker-rate-matrix').close();
    calculateFreightAndHSD();
    showToast('KL rates saved', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    button.disabled = false;
  }
}

async function loadTankerPumpSuggestions() {
  if (state.user?.role !== 'master') return;
  try {
    const response = await fetch(`${API_BASE}/tanker-reports/pump-suggestions`, {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (!response.ok) return;
    state.tankerPumps = await response.json();
    document.getElementById('tanker-pump-options').replaceChildren(
      ...state.tankerPumps.map(pump => new Option(pump.name, pump.name))
    );
  } catch (error) {
    console.error('Could not load pump suggestions', error);
  }
}

function applyTankerPumpRate() {
  const name = document.getElementById('tanker-pump').value.trim().toLowerCase();
  const pump = (state.tankerPumps || []).find(item => item.name.toLowerCase() === name);
  if (pump?.hsd_rate != null) document.getElementById('tanker-hsd-rate').value = pump.hsd_rate;
  calculateFreightAndHSD();
}

function filterTankerVehicles() {
  const search = document.getElementById('tanker-vehicle-search').value.trim().toLowerCase();
  const select = document.getElementById('tanker-vehicle-id');
  const selected = select.value;
  select.replaceChildren(new Option('-- Choose Vehicle --', ''));
  for (const vehicle of state.vehicles) {
    if (String(vehicle.id) === selected || vehicle.vehicle_number.toLowerCase().includes(search)) {
      select.add(new Option(
        `${vehicle.vehicle_number} (${vehicle.firm_name || vehicle.vehicle_class})`,
        vehicle.id
      ));
    }
  }
  select.value = selected;
}

function loadTankerVehicleVolume() {
  const vehicleId = Number(document.getElementById('tanker-vehicle-id').value);
  const vehicle = state.vehicles.find(item => item.id === vehicleId);
  document.getElementById('tanker-volume-kl').value = vehicle?.volume_kl ?? 0;
  calculateFreightAndHSD();
  applyTankerPointRate();
}

function displayFreightComponent(amount) {
  return amount == null ? '-' : Number(amount).toFixed(2);
}

function isTonTanker(vehicle) {
  return ['city fuels bullet', 'city fules bullet'].includes(vehicle?.firm_name?.trim().toLowerCase());
}

function calculateFreightAndHSD() {
  const field = name => document.getElementById('tanker-' + name);
  const vehicle = state.vehicles.find(item => item.id === Number(field('vehicle-id').value));
  const isTon = isTonTanker(vehicle);
  const wasTon = !field('rate').readOnly;
  const rtkm = Number(field('rtkm').value);
  const volume = Number(field('volume-kl').value);
  const isBfdz = rtkm > 40;
  let freight = null;

  for (const name of ['volume-kl', 'rate-per-kl', 'bfdz', 'fdz']) {
    field(name).closest('.form-group').hidden = isTon;
  }
  field('tonnage').closest('.form-group').hidden = !isTon;
  field('rate-label').textContent = isTon ? 'Ton Rate' : 'BFDZ Rate';
  field('rate').readOnly = !isTon;
  field('rate').closest('.form-group').hidden = !isTon && !isBfdz;
  field('rate-per-kl').closest('.form-group').hidden = isTon || isBfdz;
  field('volume-kl').setCustomValidity('');
  field('bfdz').value = '';
  field('fdz').value = '';

  if (isTon) {
    if (!wasTon) field('rate').value = '';
    const tonnage = Number(field('tonnage').value);
    const rate = Number(field('rate').value);
    if (tonnage > 0 && rate > 0) freight = tonnage * rate * rtkm;
  } else {
    const category = isBfdz ? 'BFDZ' : 'FDZ';
    const band = (state.tankerRateBands || []).find(item =>
      item.category === category && item.min_kl <= volume && (item.max_kl == null || volume <= item.max_kl)
    );
    const rate = band?.rate ?? null;
    field('rate').value = isBfdz ? rate ?? '' : '';
    field('rate-per-kl').value = isBfdz ? '' : rate ?? '';
    if (rate === null && vehicle && volume > 0 && rtkm > 0 && state.tankerRateBands) {
      field('volume-kl').setCustomValidity('No rate configured for this vehicle volume');
    }
    if (rate !== null && rtkm > 0) {
      freight = volume * rate * (isBfdz ? rtkm : 1);
      field(isBfdz ? 'bfdz' : 'fdz').value = freight.toFixed(2);
    }
  }

  field('freight').value = freight === null ? '' : freight.toFixed(2);
  field('hsd-amount').value = (Number(field('hsd-ltr').value) * Number(field('hsd-rate').value)).toFixed(2);
}

function selectedTankerRoute() {
  const find = name => {
    const id = Number(document.getElementById(name).value);
    return (state.routePoints || []).find(point => point.id === id);
  };
  return [find('tanker-loading-point'), find('tanker-unloading-point')];
}

function applyTankerPointRate() {
  const rate = document.getElementById('tanker-rate');
  if (rate.readOnly) return;

  const [loading, unloading] = selectedTankerRoute();
  const rates = new Set([loading?.default_rate, unloading?.default_rate].filter(value => value > 0));
  rate.value = rates.size === 1 ? [...rates][0] : '';
  calculateFreightAndHSD();
}

function applyTankerRoute() {
  const [loading, unloading] = selectedTankerRoute();
  const distance = document.getElementById('tanker-rtkm');
  const paired = Boolean(loading && unloading);
  const pair = (state.routePairs || []).find(
    item => item.loading_id === loading?.id && item.unloading_id === unloading?.id
  );
  distance.readOnly = !paired && Boolean(loading || unloading);
  distance.value = paired ? pair?.rtkm ?? '' : (loading || unloading)?.default_rtkm ?? '';
  document.getElementById('save-route-pair').hidden = !paired;
  calculateFreightAndHSD();
  applyTankerPointRate();
}

async function saveTankerRoutePair(defaultDistance) {
  const [loading, unloading] = selectedTankerRoute();
  const rtkm = defaultDistance ?? Number(document.getElementById('tanker-rtkm').value);
  if (!loading || !unloading || rtkm <= 0) {
    showToast('Select both points and enter a positive RTKM', 'error');
    return;
  }
  try {
    const response = await fetch(`${API_BASE}/route-points/pairs`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ loading_id: loading.id, unloading_id: unloading.id, rtkm })
    });
    if (!response.ok) throw new Error((await response.json()).message || 'Could not save route RTKM');
    await loadRoutePoints();
    showToast('Route pair RTKM saved', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function handleCreateTankerReport(e) {
  e.preventDefault();
  const [loading, unloading] = selectedTankerRoute();
  const payload = {
    loading_point_id: loading?.id,
    unloading_point_id: unloading?.id,
    report_date: document.getElementById('tanker-date').value || undefined,
    vehicle_id: parseInt(document.getElementById('tanker-vehicle-id').value),
    ul_point: (loading || unloading)?.name || "",
    rtkm: parseFloat(document.getElementById('tanker-rtkm').value) || 0,
    rate: parseFloat(document.getElementById('tanker-rate').value) || 0,
    rate_per_kl: Number(document.getElementById('tanker-rate-per-kl').value),
    pump: document.getElementById('tanker-pump').value,
    hsd_ltr: parseFloat(document.getElementById('tanker-hsd-ltr').value) || 0,
    hsd_rate: parseFloat(document.getElementById('tanker-hsd-rate').value) || 0,
    hsd_amount: parseFloat(document.getElementById('tanker-hsd-amount').value) || 0
  };

  const vehicle = state.vehicles.find(item => item.id === payload.vehicle_id);
  const volume = Number(document.getElementById('tanker-volume-kl').value);
  if (isTonTanker(vehicle)) {
    payload.tonnage = Number(document.getElementById('tanker-tonnage').value) || undefined;
  } else if (volume > 0 && volume !== vehicle?.volume_kl) {
    payload.volume_kl = volume;
  }

  try {
    const res = await fetch(`${API_BASE}/tanker-reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to create tanker daily entry');
    }

    if (vehicle && payload.volume_kl !== undefined) vehicle.volume_kl = payload.volume_kl;
    showToast('Tanker report entry saved!', 'success');
    document.getElementById('form-tanker-report').reset();
    filterTankerVehicles();
    await loadTankerPumpSuggestions();
    document.getElementById('tanker-date').value = new Date().toISOString().split('T')[0];
    loadTankerVehicleVolume();
    await loadTankerReports();
    await loadRoutePoints();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadTankerReports() {
  if (state.vehicles.length === 0) await loadVehicles();
  const month = document.getElementById('filter-month').value;
  let url = `${API_BASE}/tanker-reports`;
  if (month) url += `?month=${month}`;

  try {
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    const reports = await res.json();
    renderTankerReportsTable(reports);
  } catch (err) {
    console.error(err);
  }
}

function renderTankerReportsTable(reports) {
  state.tankerReports = reports || [];
  const tbody = document.getElementById('tbody-tanker-reports');
  if (!reports || reports.length === 0) {
    tbody.innerHTML = `<tr><td colspan="13" style="text-align: center; color: var(--color-text-muted);">No tanker entries recorded for this filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = reports.map((r, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${r.report_date}</td>
      <td><strong>${r.vehicle_number || '#' + r.vehicle_id}</strong></td>
      <td>${r.ul_point}</td>
      <td>${r.rtkm}</td>
      <td>${r.rate}</td>
      <td>${displayFreightComponent(r.bfdz)}</td>
      <td>${displayFreightComponent(r.fdz)}</td>
      <td><strong>₹${r.freight.toLocaleString()}</strong></td>
      <td>${r.pump || '-'}</td>
      <td>${r.hsd_ltr}</td>
      <td>₹${r.hsd_amount.toLocaleString()}</td>
      <td>${state.user?.role === 'master'
        ? `<button type="button" class="btn btn-secondary btn-sm" onclick="openTankerEdit(${r.id})">Request Edit</button>`
        : '-'}</td>
    </tr>
  `).join('');
}

function updateTankerEditUnit(form) {
  const vehicle = state.vehicles.find(item => item.id === Number(form.elements.vehicle_id.value));
  const ton = isTonTanker(vehicle);
  for (const [name, visible] of [['volume_kl', !ton], ['tonnage', ton], ['rate', ton]]) {
    const input = form.elements.namedItem(name);
    input.disabled = !visible || form.elements.rtkm.readOnly;
    input.closest('label').hidden = !visible;
  }
}

function openTankerEdit(reportId) {
  const report = state.tankerReports.find(item => item.id === reportId);
  if (!report) return;
  const dialog = document.getElementById('tanker-edit-dialog');
  const form = dialog.querySelector('form');
  form.dataset.reportId = report.id;
  for (const name of ['report_date', 'ul_point', 'rtkm', 'pump', 'hsd_ltr', 'hsd_rate']) {
    form.elements.namedItem(name).value = report[name] ?? '';
  }
  form.elements.namedItem('rtkm').readOnly =
    report.tonnage == null && (report.volume_kl == null || (report.bfdz != null && report.fdz != null));
  const vehicle = form.elements.vehicle_id;
  vehicle.replaceChildren(...state.vehicles.map(item => new Option(item.vehicle_number, item.id)));
  if (!state.vehicles.some(item => item.id === report.vehicle_id)) {
    vehicle.add(new Option(report.vehicle_number || String(report.vehicle_id), report.vehicle_id));
  }
  vehicle.value = report.vehicle_id;
  vehicle.disabled = form.elements.rtkm.readOnly;
  for (const [name, type] of [['loading_point_id', 'LOADING'], ['unloading_point_id', 'UNLOADING']]) {
    const select = form.elements.namedItem(name);
    select.replaceChildren(new Option('Keep current route unless selecting a point', ''));
    for (const point of state.routePoints || []) {
      if (point.point_type === type || point.point_type === 'BOTH') select.add(new Option(point.name, point.id));
    }
    select.disabled = form.elements.rtkm.readOnly;
  }
  for (const name of ['volume_kl', 'tonnage', 'rate']) {
    form.elements.namedItem(name).value = report[name] ?? '';
  }
  updateTankerEditUnit(form);
  dialog.showModal();
}

async function submitTankerEdit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const report = state.tankerReports.find(item => item.id === Number(form.dataset.reportId));
  if (!report) return;
  const payload = {};
  for (const [name, value] of new FormData(form)) {
    const original = report[name];
    const input = form.elements.namedItem(name);
    const numeric = input.type === 'number' || name.endsWith('_id');
    if (numeric && value === '') continue;
    const updated = numeric ? Number(value) : value.trim();
    if (updated !== (original ?? '')) payload[name] = updated;
  }
  if (!Object.keys(payload).length) {
    showToast('Change at least one report field', 'info');
    return;
  }

  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const response = await fetch(`${API_BASE}/tanker-reports/${report.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error((await response.json()).message || 'Could not submit the edit request');
    form.closest('dialog').close();
    showToast('Edit request sent to the Admin', 'success');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    submit.disabled = false;
  }
}

// Change Password Modal Handlers
function openChangePasswordModal() {
  const modal = document.getElementById('modal-change-password');
  if (modal) modal.classList.add('active');
}

function closeChangePasswordModal() {
  const modal = document.getElementById('modal-change-password');
  if (modal) modal.classList.remove('active');
  const form = document.getElementById('form-change-password');
  if (form) form.reset();
}

async function handleAuthChangePassword(e) {
  e.preventDefault();
  const old_password = document.getElementById('cp-old-password').value;
  const new_password = document.getElementById('cp-new-password').value;
  const confirm_password = document.getElementById('cp-confirm-password').value;

  if (new_password !== confirm_password) {
    showToast('New passwords do not match', 'error');
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify({ old_password, new_password })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Password change failed');
    }

    showToast('Password updated successfully!', 'success');
    closeChangePasswordModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================

// ==========================================
// Vehicle Tax & Government Charges Module (Frontend)
// ==========================================

let activeTaxSubtab = 'taxes';

function switchTaxSubtab(tabName) {
  activeTaxSubtab = tabName;
  document.querySelectorAll('.subtab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.subtab-pane').forEach(pane => pane.style.display = 'none');

  const activeBtn = document.getElementById(`subtab-btn-${tabName}`);
  const activePane = document.getElementById(`subtab-content-${tabName}`);
  if (activeBtn) activeBtn.classList.add('active');
  if (activePane) activePane.style.display = 'block';

  const sel = document.getElementById('tax-vehicle-id');
  const vehicleId = sel ? sel.value : null;
  if (!vehicleId) return;

  if (tabName === 'taxes' || tabName === 'history') loadTaxesForSelectedVehicle();
  if (tabName === 'charges') loadGovernmentCharges(vehicleId);
  if (tabName === 'challans') loadChallans(vehicleId);
  if (tabName === 'fastag') loadFASTag(vehicleId);
}

function selectVehicleTaxes(vehicleId) {
  switchTab('taxes');
  const sel = document.getElementById('tax-vehicle-id');
  if (sel) {
    sel.value = vehicleId;
    loadTaxesForSelectedVehicle();
  }
}

async function loadTaxes() {
  if (state.vehicles.length === 0) await loadVehicles();
  const sel = document.getElementById('tax-vehicle-id');
  if (!sel) return;

  if (!sel.value && state.vehicles.length > 0) {
    sel.value = state.vehicles[0].id;
  }
  loadTaxesForSelectedVehicle();
}

async function loadTaxesForSelectedVehicle() {
  const sel = document.getElementById('tax-vehicle-id');
  if (!sel || !sel.value) return;
  const vehicleId = sel.value;

  const veh = state.vehicles.find(v => v.id === parseInt(vehicleId));
  const infoSpan = document.getElementById('tax-vehicle-info');
  if (infoSpan && veh) {
    infoSpan.innerText = `${veh.make || ''} ${veh.model || ''} | Class: ${veh.vehicle_class}`;
  }

  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/taxes`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const msg = err.detail || 'Failed to load taxes.';
      document.getElementById('tax-cards-container').innerHTML = `<div style="color: var(--color-error); padding: 1rem;">${msg}</div>`;
      document.getElementById('tbody-tax-history').innerHTML = `<tr><td colspan="9" style="text-align: center; color: var(--color-error);">${msg}</td></tr>`;
      return;
    }

    const taxes = await res.json();
    renderTaxCards(taxes, vehicleId);
    renderTaxHistoryTable(taxes);
  } catch (err) {
    console.error(err);
  }

  if (activeTaxSubtab === 'charges') loadGovernmentCharges(vehicleId);
  if (activeTaxSubtab === 'challans') loadChallans(vehicleId);
  if (activeTaxSubtab === 'fastag') loadFASTag(vehicleId);
}

function renderTaxCards(taxes, vehicleId) {
  const container = document.getElementById('tax-cards-container');
  if (!taxes || taxes.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; background: var(--color-surface); padding: 2rem; border-radius: var(--radius-md); border: 1px dashed var(--color-border); text-align: center; color: var(--color-text-muted);">
        No active tax records recorded for this vehicle.
        ${state.user && state.user.role === 'master' ? '<br><button class="btn btn-accent btn-sm" style="margin-top: 0.75rem;" onclick="toggleAddTaxForm()">+ Record Tax Payment</button>' : ''}
      </div>`;
    return;
  }

  const isMaster = state.user && state.user.role === 'master';
  const isAdmin = state.user && state.user.role === 'admin';

  // Sort: Active and Due Soon first, then Overdue, then Expired
  const displayTaxes = [...taxes].slice(0, 6);

  container.innerHTML = displayTaxes.map(t => {
    const statusClass = `badge-${t.status.toLowerCase()}`;
    const amountFmt = Number(t.amount).toLocaleString('en-IN');
    const validUntilStr = t.valid_until ? new Date(t.valid_until).toLocaleDateString('en-GB') : 'N/A';
    const paidStr = t.payment_date ? new Date(t.payment_date).toLocaleDateString('en-GB') : 'Unpaid';
    const dueStr = t.due_date ? new Date(t.due_date).toLocaleDateString('en-GB') : 'N/A';

    const cleanTaxType = formatTaxType(t.tax_type);

    let receiptButton = '';
    if (t.receipt_file_url) {
      const receiptFilename = t.receipt_file_url.split('/').pop();
      const receiptUrl = `${API_BASE}/taxes/receipt/${receiptFilename}?token=${state.token}`;
      receiptButton = `<a href="${receiptUrl}" target="_blank" class="btn btn-secondary btn-sm">🧾 View Receipt</a>`;
    } else if (isMaster) {
      receiptButton = `<button class="btn btn-secondary btn-sm" onclick="openTaxReceiptModal(${t.id}, ${vehicleId}, '${cleanTaxType} (₹${amountFmt})')">📤 Upload Receipt</button>`;
    } else {
      receiptButton = `<span style="font-size: 0.75rem; color: var(--color-text-muted);">No Receipt</span>`;
    }

    return `
      <div class="tax-card">
        <div>
          <div class="tax-card-header">
            <div class="tax-card-title">${cleanTaxType}</div>
            <span class="badge ${statusClass}">${t.status.replace(/_/g, ' ')}</span>
          </div>
          <div class="tax-card-amount">₹${amountFmt}</div>
          <div class="tax-card-meta">
            <span>State / Authority:</span>
            <strong>${t.state}${t.tax_authority ? ` (${t.tax_authority})` : ''}</strong>
          </div>
          <div class="tax-card-meta">
            <span>Valid Until:</span>
            <strong>${validUntilStr}</strong>
          </div>
          <div class="tax-card-meta">
            <span>${t.payment_date ? 'Paid On:' : 'Due Date:'}</span>
            <span>${t.payment_date ? paidStr : dueStr}</span>
          </div>
          ${t.challan_number ? `<div class="tax-card-meta"><span>Challan Ref:</span><span>${t.challan_number}</span></div>` : ''}
        </div>
        <div class="tax-card-actions">
          ${receiptButton}
          ${isAdmin ? `<button class="btn btn-secondary btn-sm" style="color: var(--color-error);" onclick="handleDeleteTax(${t.id}, ${vehicleId})">Delete</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function renderTaxHistoryTable(taxes) {
  const tbody = document.getElementById('tbody-tax-history');
  if (!taxes || taxes.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; color: var(--color-text-muted);">No history recorded yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = taxes.map(t => {
    const statusClass = `badge-${t.status.toLowerCase()}`;
    const pStart = t.period_start ? new Date(t.period_start).toLocaleDateString('en-GB') : '';
    const pEnd = t.period_end ? new Date(t.period_end).toLocaleDateString('en-GB') : '';
    const paid = t.payment_date ? new Date(t.payment_date).toLocaleDateString('en-GB') : 'Pending';
    const valid = t.valid_until ? new Date(t.valid_until).toLocaleDateString('en-GB') : '';

    let receiptLink = '<span style="color: var(--color-text-muted);">-</span>';
    if (t.receipt_file_url) {
      const receiptFilename = t.receipt_file_url.split('/').pop();
      receiptLink = `<a href="${API_BASE}/taxes/receipt/${receiptFilename}?token=${state.token}" target="_blank" style="color: var(--color-accent); font-weight: 600;">Receipt ↗</a>`;
    }

    return `
      <tr>
        <td>${pStart} – ${pEnd}</td>
        <td><strong>${formatTaxType(t.tax_type)}</strong></td>
        <td>${t.state}</td>
        <td>₹${Number(t.amount).toLocaleString('en-IN')}</td>
        <td>${paid}</td>
        <td>${valid}</td>
        <td><span class="badge ${statusClass}">${t.status.replace(/_/g, ' ')}</span></td>
        <td>${t.challan_number || t.payment_reference || '-'}</td>
        <td>${receiptLink}</td>
      </tr>
    `;
  }).join('');
}

function toggleAddTaxForm() {
  const form = document.getElementById('card-add-tax');
  form.style.display = form.style.display === 'none' ? 'block' : 'none';
}

async function handleCreateTax(e) {
  e.preventDefault();
  const vehicleId = document.getElementById('tax-vehicle-id').value;
  if (!vehicleId) {
    showToast('Please select a vehicle first', 'error');
    return;
  }

  const payload = {
    tax_type: document.getElementById('tax-type').value,
    state: document.getElementById('tax-state').value,
    tax_authority: document.getElementById('tax-authority').value || null,
    amount: parseFloat(document.getElementById('tax-amount').value),
    period_start: document.getElementById('tax-period-start').value,
    period_end: document.getElementById('tax-period-end').value,
    payment_date: document.getElementById('tax-payment-date').value || null,
    due_date: document.getElementById('tax-due-date').value || null,
    valid_from: document.getElementById('tax-valid-from').value || null,
    valid_until: document.getElementById('tax-valid-until').value,
    payment_reference: document.getElementById('tax-payment-ref').value || null,
    challan_number: document.getElementById('tax-challan-number').value || null,
    notes: document.getElementById('tax-notes').value || null
  };

  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/taxes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to record tax');
    }

    showToast('Tax record saved successfully!', 'success');
    document.getElementById('form-add-tax').reset();
    toggleAddTaxForm();
    loadTaxesForSelectedVehicle();
    if (state.user && state.user.role === 'admin') loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteTax(taxId, vehicleId) {
  if (!confirm('Are you sure you want to delete this tax record?')) return;
  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/taxes/${taxId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to delete tax record');
    }
    showToast('Tax record deleted', 'info');
    loadTaxesForSelectedVehicle();
    if (state.user && state.user.role === 'admin') loadDashboardMetrics();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Receipt Modal Handlers
function openTaxReceiptModal(taxId, vehicleId, details) {
  const currentVehId = vehicleId || (document.getElementById('tax-vehicle-id') ? document.getElementById('tax-vehicle-id').value : '');
  const modal = document.getElementById('modal-upload-tax-receipt');
  if (!modal) return;
  document.getElementById('receipt-tax-id').value = taxId;
  document.getElementById('receipt-vehicle-id').value = currentVehId;
  document.getElementById('receipt-tax-details').value = details || `Tax #${taxId}`;
  document.getElementById('receipt-tax-file').value = '';
  modal.classList.add('active');
}

function closeTaxReceiptModal() {
  const modal = document.getElementById('modal-upload-tax-receipt');
  if (modal) modal.classList.remove('active');
}

async function handleTaxReceiptUploadSubmit(e) {
  e.preventDefault();
  const taxId = document.getElementById('receipt-tax-id').value;
  let vehicleId = document.getElementById('receipt-vehicle-id').value;
  if (!vehicleId) {
    vehicleId = document.getElementById('tax-vehicle-id') ? document.getElementById('tax-vehicle-id').value : '';
  }
  const fileInput = document.getElementById('receipt-tax-file');

  if (!fileInput.files || fileInput.files.length === 0) {
    showToast('Please select a receipt file', 'error');
    return;
  }

  const formData = new FormData();
  formData.append('file', fileInput.files[0]);

  try {
    showToast('Uploading receipt...', 'info');
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/taxes/${taxId}/receipt`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${state.token}` },
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to upload receipt');
    }

    showToast('Receipt uploaded successfully!', 'success');
    closeTaxReceiptModal();
    loadTaxesForSelectedVehicle();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// Government Charges
// ==========================================

function toggleAddChargeForm() {
  const form = document.getElementById('card-add-charge');
  form.style.display = form.style.display === 'none' ? 'block' : 'none';
}

async function loadGovernmentCharges(vehicleId) {
  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/government-charges`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;
    const charges = await res.json();
    renderGovernmentChargesTable(charges, vehicleId);
  } catch (err) {
    console.error(err);
  }
}

function renderGovernmentChargesTable(charges, vehicleId) {
  const tbody = document.getElementById('tbody-charges');
  if (!charges || charges.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--color-text-muted);">No government charges recorded.</td></tr>`;
    return;
  }

  const isMaster = state.user && state.user.role === 'master';
  tbody.innerHTML = charges.map(c => `
    <tr>
      <td><strong>${c.charge_type.replace(/_/g, ' ')}</strong></td>
      <td>${c.state} ${c.authority ? `(${c.authority})` : ''}</td>
      <td>${new Date(c.period_start).toLocaleDateString('en-GB')} – ${new Date(c.period_end).toLocaleDateString('en-GB')}</td>
      <td>${new Date(c.valid_until).toLocaleDateString('en-GB')}</td>
      <td>₹${Number(c.amount).toLocaleString('en-IN')}</td>
      <td><span class="badge badge-${c.status.toLowerCase()}">${c.status.replace(/_/g, ' ')}</span></td>
      <td>
        ${isMaster ? `<button class="btn btn-secondary btn-sm" style="color: var(--color-error);" onclick="handleDeleteCharge(${c.id}, ${vehicleId})">Delete</button>` : '-'}
      </td>
    </tr>
  `).join('');
}

async function handleCreateCharge(e) {
  e.preventDefault();
  const vehicleId = document.getElementById('tax-vehicle-id').value;
  if (!vehicleId) {
    showToast('Select a vehicle first', 'error');
    return;
  }

  const payload = {
    charge_type: document.getElementById('charge-type').value,
    state: document.getElementById('charge-state').value,
    authority: document.getElementById('charge-authority').value || null,
    amount: parseFloat(document.getElementById('charge-amount').value),
    period_start: document.getElementById('charge-period-start').value,
    period_end: document.getElementById('charge-period-end').value,
    payment_date: document.getElementById('charge-payment-date').value || null,
    valid_until: document.getElementById('charge-valid-until').value,
    payment_reference: document.getElementById('charge-payment-ref').value || null
  };

  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/government-charges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to save charge');
    }

    showToast('Government charge recorded!', 'success');
    document.getElementById('form-add-charge').reset();
    toggleAddChargeForm();
    loadGovernmentCharges(vehicleId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteCharge(chargeId, vehicleId) {
  if (!confirm('Delete this government charge record?')) return;
  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/government-charges/${chargeId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (res.ok) {
      showToast('Charge deleted', 'info');
      loadGovernmentCharges(vehicleId);
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// Challans
// ==========================================

function toggleAddChallanForm() {
  const form = document.getElementById('card-add-challan');
  form.style.display = form.style.display === 'none' ? 'block' : 'none';
}

async function loadChallans(vehicleId) {
  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/challans`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;
    const challans = await res.json();
    renderChallansTable(challans, vehicleId);
  } catch (err) {
    console.error(err);
  }
}

function renderChallansTable(challans, vehicleId) {
  const tbody = document.getElementById('tbody-challans');
  if (!challans || challans.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--color-text-muted);">No challans recorded.</td></tr>`;
    return;
  }

  const isMaster = state.user && state.user.role === 'master';
  tbody.innerHTML = challans.map(ch => `
    <tr>
      <td><strong>${ch.challan_number}</strong></td>
      <td>${ch.authority || '-'}</td>
      <td>${ch.reason || '-'}</td>
      <td>${new Date(ch.issue_date).toLocaleDateString('en-GB')}</td>
      <td>${ch.due_date ? new Date(ch.due_date).toLocaleDateString('en-GB') : '-'}</td>
      <td>₹${Number(ch.amount).toLocaleString('en-IN')}</td>
      <td><span class="badge badge-${ch.status.toLowerCase()}">${ch.status}</span></td>
      <td>
        ${isMaster ? `<button class="btn btn-secondary btn-sm" style="color: var(--color-error);" onclick="handleDeleteChallan(${ch.id}, ${vehicleId})">Delete</button>` : '-'}
      </td>
    </tr>
  `).join('');
}

async function handleCreateChallan(e) {
  e.preventDefault();
  const vehicleId = document.getElementById('tax-vehicle-id').value;
  if (!vehicleId) {
    showToast('Select a vehicle first', 'error');
    return;
  }

  const payload = {
    challan_number: document.getElementById('challan-num').value,
    authority: document.getElementById('challan-authority').value || null,
    issue_date: document.getElementById('challan-issue-date').value,
    amount: parseFloat(document.getElementById('challan-amount').value),
    due_date: document.getElementById('challan-due-date').value || null,
    status: document.getElementById('challan-status').value,
    reason: document.getElementById('challan-reason').value || null
  };

  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/challans`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to save challan');
    }

    showToast('Challan record saved!', 'success');
    document.getElementById('form-add-challan').reset();
    toggleAddChallanForm();
    loadChallans(vehicleId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteChallan(challanId, vehicleId) {
  if (!confirm('Delete this challan record?')) return;
  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/challans/${challanId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (res.ok) {
      showToast('Challan deleted', 'info');
      loadChallans(vehicleId);
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// FASTag
// ==========================================

async function loadFASTag(vehicleId) {
  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/fastag`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;
    const tag = await res.json();

    document.getElementById('fastag-number').value = tag.tag_number || '';
    document.getElementById('fastag-provider').value = tag.tag_provider || '';
    document.getElementById('fastag-status').value = tag.tag_status || 'ACTIVE';
    document.getElementById('fastag-account-ref').value = tag.linked_account_ref || '';
    document.getElementById('fastag-balance').value = tag.last_balance !== null && tag.last_balance !== undefined ? tag.last_balance : '';
    document.getElementById('fastag-notes').value = tag.notes || '';

    const alertBox = document.getElementById('fastag-alert-box');
    const tabBtn = document.getElementById('subtab-btn-fastag');
    const isLowBalance = tag.tag_status === 'LOW_BALANCE' || (tag.last_balance !== null && tag.last_balance !== undefined && Number(tag.last_balance) <= 0);

    if (alertBox) {
      if (isLowBalance) {
        const balFmt = Number(tag.last_balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
        alertBox.className = 'alert-box alert-box-warning';
        alertBox.innerHTML = `⚠️ <strong>FASTag Deficit Alert:</strong> Current balance is <strong>₹${balFmt}</strong>. Tag status is set to <strong>LOW BALANCE</strong>. Toll deductions may be impacted. Please recharge the FASTag account.`;
        alertBox.style.display = 'flex';
      } else if (tag.last_balance !== null && tag.last_balance !== undefined) {
        const balFmt = Number(tag.last_balance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
        alertBox.className = 'alert-box alert-box-success';
        alertBox.innerHTML = `✓ <strong>FASTag Active:</strong> Available balance is <strong>₹${balFmt}</strong>. Status: <strong>${tag.tag_status}</strong>.`;
        alertBox.style.display = 'flex';
      } else {
        alertBox.style.display = 'none';
      }
    }

    if (tabBtn) {
      tabBtn.innerHTML = isLowBalance ? `FASTag <span style="color: var(--color-error); font-weight: bold;">⚠️</span>` : `FASTag`;
    }
  } catch (err) {
    console.error(err);
  }
}

async function handleSaveFASTag(e) {
  e.preventDefault();
  const vehicleId = document.getElementById('tax-vehicle-id').value;
  if (!vehicleId) {
    showToast('Select a vehicle first', 'error');
    return;
  }

  const payload = {
    tag_number: document.getElementById('fastag-number').value || null,
    tag_provider: document.getElementById('fastag-provider').value || null,
    tag_status: document.getElementById('fastag-status').value,
    linked_account_ref: document.getElementById('fastag-account-ref').value || null,
    last_balance: document.getElementById('fastag-balance').value ? parseFloat(document.getElementById('fastag-balance').value) : null,
    notes: document.getElementById('fastag-notes').value || null
  };

  try {
    const res = await fetch(`${API_BASE}/vehicles/${vehicleId}/fastag`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to update FASTag information');
    }

    showToast('FASTag details updated successfully!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// Excel Export
// ==========================================

async function handleExportTaxesExcel() {
  try {
    showToast('Generating Fleet Tax Excel report...', 'info');
    const res = await fetch(`${API_BASE}/admin/taxes/export`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to export tax report');
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Fleet_Taxes_Export_${new Date().toISOString().split('T')[0]}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showToast('Tax report downloaded successfully!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Tanker Daily Report Excel Export
async function handleExportExcel() {
  try {
    showToast('Generating Tanker Daily Reports Excel...', 'info');
    const monthSelect = document.getElementById('filter-month');
    const month = monthSelect ? monthSelect.value : '';
    let url = `${API_BASE}/tanker-reports/export`;
    if (month) {
      url += `?month=${month}`;
    }
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to export tanker reports');
    }

    const blob = await res.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `Tanker_Daily_Report_${month ? 'Month_' + month : 'All'}_${new Date().getFullYear()}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(downloadUrl);
    showToast('Tanker report downloaded successfully!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// Firm Management Module
// ==========================================
async function loadFirms() {
  try {
    const res = await fetch(`${API_BASE}/firms`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    state.firms = await res.json();
    populateFirmDropdowns();
    renderFirmsTable();
  } catch (err) {
    console.error('Failed to load firms', err);
  }
}

function populateFirmDropdowns() {
  const vehFirmSelect = document.getElementById('veh-firm-id');
  const filterVehFirm = document.getElementById('filter-vehicle-firm');
  const filterFinFirm = document.getElementById('fin-filter-firm');
  const alertNoFirms = document.getElementById('alert-no-firms');
  const btnSubmitVehicle = document.getElementById('btn-submit-vehicle');

  const hasFirms = state.firms && state.firms.length > 0;

  if (alertNoFirms) {
    alertNoFirms.style.display = hasFirms ? 'none' : 'block';
  }
  if (btnSubmitVehicle) {
    btnSubmitVehicle.disabled = !hasFirms;
    if (!hasFirms) {
      btnSubmitVehicle.title = 'Please register a firm first before adding vehicles';
    } else {
      btnSubmitVehicle.title = '';
    }
  }

  const optionsHTML = `<option value="">-- Choose Firm (Compulsory) --</option>` +
    (state.firms || []).map(f => `<option value="${f.id}">${f.name}</option>`).join('');

  if (vehFirmSelect) {
    const prev = vehFirmSelect.value;
    vehFirmSelect.innerHTML = optionsHTML;
    if (prev) vehFirmSelect.value = prev;
  }

  const filterOptionsHTML = `<option value="">All Firms</option>` +
    (state.firms || []).map(f => `<option value="${f.id}">${f.name}</option>`).join('');

  if (filterVehFirm) {
    const prev = filterVehFirm.value;
    filterVehFirm.innerHTML = filterOptionsHTML;
    if (prev) filterVehFirm.value = prev;
  }

  if (filterFinFirm) {
    const prev = filterFinFirm.value;
    filterFinFirm.innerHTML = filterOptionsHTML;
    if (prev) filterFinFirm.value = prev;
  }
}

function renderFirmsTable() {
  const tbody = document.getElementById('tbody-firms-list');
  if (!tbody) return;

  if (!state.firms || state.firms.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--color-warning);">No firms registered yet. Add your first firm above!</td></tr>`;
    return;
  }

  const isMaster = state.user && state.user.role === 'master';
  tbody.innerHTML = state.firms.map(f => `
    <tr>
      <td><strong>${f.name}</strong></td>
      <td>${f.registration_number || '-'}</td>
      <td><span class="badge badge-info">${f.vehicle_count || 0} vehicles</span></td>
      <td>
        ${isMaster ? `<button class="btn btn-danger btn-sm" onclick="handleDeleteFirm(${f.id})">Delete</button>` : '-'}
      </td>
    </tr>
  `).join('');
}

function openFirmsModal() {
  const modal = document.getElementById('modal-firms');
  if (modal) {
    modal.classList.add('active');
    loadFirms();
  }
}

function closeFirmsModal() {
  const modal = document.getElementById('modal-firms');
  if (modal) modal.classList.remove('active');
  const form = document.getElementById('form-create-firm');
  if (form) form.reset();
}

async function handleCreateFirmSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('firm-name').value.trim();
  const registration_number = document.getElementById('firm-reg-no').value.trim() || null;
  const contact_person = document.getElementById('firm-contact').value.trim() || null;
  const phone = document.getElementById('firm-phone').value.trim() || null;

  try {
    const res = await fetch(`${API_BASE}/firms`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify({ name, registration_number, contact_person, phone })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to create firm');
    }

    showToast(`Firm "${name}" registered successfully!`, 'success');
    document.getElementById('form-create-firm').reset();
    await loadFirms();
    await loadVehicles();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteFirm(firmId) {
  if (!confirm('Are you sure you want to delete this firm? This is only allowed if no vehicles are linked to it.')) return;

  try {
    const res = await fetch(`${API_BASE}/firms/${firmId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to delete firm. Ensure no vehicles are linked.');
    }

    showToast('Firm deleted successfully', 'info');
    await loadFirms();
    await loadVehicles();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// Route & Loading Points (RTKM Auto-Fetch)
// ==========================================
async function loadRoutePoints() {
  try {
    const res = await fetch(`${API_BASE}/route-points`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    state.routePoints = await res.json();
    if (state.user?.role === 'master') {
      const pairs = await fetch(`${API_BASE}/route-points/pairs`, {
        headers: { Authorization: `Bearer ${state.token}` }
      });
      if (pairs.ok) state.routePairs = await pairs.json();
    }
    populateRoutePointDropdown();
    applyTankerRoute();
  } catch (err) {
    console.error('Failed to load route points', err);
  }
}

function populateRoutePointDropdown() {
  for (const [id, type] of [['tanker-loading-point', 'LOADING'], ['tanker-unloading-point', 'UNLOADING']]) {
    const select = document.getElementById(id);
    const selected = select.value;
    const names = new Set();
    select.replaceChildren(new Option('Select point', ''));
    for (const point of state.routePoints || []) {
      const name = point.name.trim().toLowerCase();
      if ((point.point_type === type || point.point_type === 'BOTH') && !names.has(name)) {
        names.add(name);
        select.add(new Option(point.name, point.id));
      }
    }
    select.value = selected;
  }
}

function openAddRoutePointModal(type) {
  if (type) document.getElementById('point-type').value = type;
  const [loading, unloading] = selectedTankerRoute();
  const opposite = type === 'UNLOADING' ? loading : type === 'LOADING' ? unloading : null;
  document.getElementById('point-default-rtkm').value = opposite?.default_rtkm ?? '';
  document.getElementById('point-default-rate').value = opposite?.default_rate ?? '';
  const modal = document.getElementById('modal-add-route-point');
  if (modal) modal.classList.add('active');
}

function closeAddRoutePointModal() {
  const modal = document.getElementById('modal-add-route-point');
  if (modal) modal.classList.remove('active');
  const form = document.getElementById('form-add-route-point');
  if (form) form.reset();
}

async function handleCreateRoutePointSubmit(e) {
  e.preventDefault();
  const point_name = document.getElementById('point-name').value.trim();
  const point_type = document.getElementById('point-type').value;
  const default_rtkm = parseFloat(document.getElementById('point-default-rtkm').value);
  const rawRate = document.getElementById('point-default-rate').value;
  const default_rate = rawRate ? parseFloat(rawRate) : null;
  const pump_station = document.getElementById('point-pump-station').value.trim() || null;

  try {
    const res = await fetch(`${API_BASE}/route-points`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify({
        name: point_name,
        point_name: point_name,
        point_type,
        default_rtkm,
        default_rate,
        pump_station
      })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to save route point');
    }

    const created = await res.json();
    const createdName = created.point_name || created.name;
    showToast(`Route point "${createdName}" saved!`, 'success');
    closeAddRoutePointModal();
    await loadRoutePoints();

    const selector = point_type === 'UNLOADING' ? 'tanker-unloading-point' : 'tanker-loading-point';
    document.getElementById(selector).value = created.id;
    applyTankerRoute();
    const [loading, unloading] = selectedTankerRoute();
    if (loading && unloading) await saveTankerRoutePair(default_rtkm);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==========================================
// Financial Log Book & Profit / Loss Module
// ==========================================

function setFinancialPreset(preset, fetchAfter = true) {
  state.financialsPreset = preset;
  document.querySelectorAll('.btn-preset').forEach(btn => {
    if (btn.id === `btn-preset-${preset}`) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  const now = new Date();
  let fromStr = '';
  let toStr = '';

  const formatYMD = (d) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  if (preset === 'today') {
    fromStr = formatYMD(now);
    toStr = formatYMD(now);
  } else if (preset === 'this_week') {
    const currentDay = now.getDay(); // 0 is Sunday
    const distanceToMonday = (currentDay + 6) % 7;
    const monday = new Date(now);
    monday.setDate(now.getDate() - distanceToMonday);
    fromStr = formatYMD(monday);
    toStr = formatYMD(now);
  } else if (preset === 'this_month') {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    fromStr = formatYMD(firstDay);
    toStr = formatYMD(now);
  } else if (preset === 'last_month') {
    const firstDayLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDayLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    fromStr = formatYMD(firstDayLastMonth);
    toStr = formatYMD(lastDayLastMonth);
  } else if (preset === 'fy') {
    // Indian FY: April 1 to March 31
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth(); // 0-indexed, 3 is April
    const fyStartYear = currentMonth >= 3 ? currentYear : currentYear - 1;
    const fyStart = new Date(fyStartYear, 3, 1);
    const fyEnd = new Date(fyStartYear + 1, 2, 31);
    fromStr = formatYMD(fyStart);
    toStr = formatYMD(fyEnd);
  } else if (preset === 'all') {
    fromStr = '';
    toStr = '';
  }

  const fromInput = document.getElementById('fin-date-from');
  const toInput = document.getElementById('fin-date-to');
  if (fromInput) fromInput.value = fromStr;
  if (toInput) toInput.value = toStr;

  if (fetchAfter) {
    loadFinancials();
  }
}

function handleFinancialDateChange() {
  document.querySelectorAll('.btn-preset').forEach(b => b.classList.remove('active'));
  state.financialsPreset = 'custom';
  loadFinancials();
}

async function loadFinancials() {
  try {
    const fromInput = document.getElementById('fin-date-from');
    const toInput = document.getElementById('fin-date-to');
    const vehInput = document.getElementById('fin-filter-vehicle');
    const firmInput = document.getElementById('fin-filter-firm');

    const dateFrom = fromInput ? fromInput.value : '';
    const dateTo = toInput ? toInput.value : '';
    const vehicleId = vehInput ? vehInput.value : '';
    const firmId = firmInput ? firmInput.value : '';

    const params = new URLSearchParams();
    if (dateFrom) params.append('date_from', dateFrom);
    if (dateTo) params.append('date_to', dateTo);
    if (vehicleId) params.append('vehicle_id', vehicleId);
    if (firmId) params.append('firm_id', firmId);

    const queryString = params.toString() ? `?${params.toString()}` : '';

    // Parallel fetch profit-loss summary and log-book entries
    const [resPL, resLB] = await Promise.all([
      fetch(`${API_BASE}/financials/profit-loss${queryString}`, {
        headers: { 'Authorization': `Bearer ${state.token}` }
      }),
      fetch(`${API_BASE}/financials/log-book${queryString}`, {
        headers: { 'Authorization': `Bearer ${state.token}` }
      })
    ]);

    if (!resPL.ok || !resLB.ok) {
      console.error('Failed to load financial records');
      return;
    }

    const plData = await resPL.json();
    const lbData = await resLB.json();

    renderFinancialMetrics(plData);
    renderLogBookLedger(lbData.entries || []);
  } catch (err) {
    console.error('loadFinancials error:', err);
  }
}

function renderFinancialMetrics(data) {
  const elIncome = document.getElementById('fin-total-income');
  const elTrips = document.getElementById('fin-trips-count');
  const elExp = document.getElementById('fin-total-expenditure');
  const elNetProfit = document.getElementById('fin-net-profit');
  const elProfitStatus = document.getElementById('fin-profit-status');
  const elMargin = document.getElementById('fin-profit-margin');
  const elRtkm = document.getElementById('fin-rtkm-count');
  const cardProfit = document.getElementById('fin-card-profit');

  if (elIncome) elIncome.innerText = `₹${Number(data.total_income || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (elTrips) elTrips.innerText = `${data.total_trips || 0} Trips Logged`;
  if (elExp) elExp.innerText = `₹${Number(data.total_expenditure || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const net = Number(data.net_profit || 0);
  const netFmt = `₹${Math.abs(net).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (elNetProfit) {
    elNetProfit.innerText = net < 0 ? `- ${netFmt}` : netFmt;
    elNetProfit.className = net >= 0 ? 'metric-value fin-profit' : 'metric-value fin-loss';
  }

  if (cardProfit) {
    if (net >= 0) {
      cardProfit.style.borderColor = 'var(--color-success)';
      if (elProfitStatus) {
        elProfitStatus.innerText = '✓ Net Profitable Operation';
        elProfitStatus.style.color = 'var(--color-success)';
      }
    } else {
      cardProfit.style.borderColor = 'var(--color-error)';
      if (elProfitStatus) {
        elProfitStatus.innerText = '⚠ Operating at Net Loss';
        elProfitStatus.style.color = 'var(--color-error)';
      }
    }
  }

  if (elMargin) elMargin.innerText = `${data.profit_margin_percent || 0}%`;
  if (elRtkm) elRtkm.innerText = `${Number(data.total_rtkm || 0).toLocaleString('en-IN')} RTKM Covered`;

  const catBreakdown = data.category_breakdown || {};
  const categories = ['tyre', 'battery', 'maintenance', 'salary', 'khuraki', 'toll', 'road_tax', 'hsd', 'others'];
  categories.forEach(cat => {
    const el = document.getElementById(`cat-amt-${cat}`);
    if (el) {
      const amt = Number(catBreakdown[cat] || 0);
      el.innerText = `₹${amt.toLocaleString('en-IN', { minimumFractionDigits: amt % 1 !== 0 ? 2 : 0 })}`;
    }
  });
}

function renderLogBookLedger(entries) {
  const tbody = document.getElementById('tbody-log-book');
  const countSpan = document.getElementById('fin-ledger-count');
  if (!tbody) return;

  if (countSpan) countSpan.innerText = `Showing ${entries.length} chronological entries`;

  if (entries.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" style="text-align: center; color: var(--color-text-muted);">No financial transactions recorded for this period.</td></tr>`;
    return;
  }

  const isMaster = state.user && state.user.role === 'master';

  tbody.innerHTML = entries.map(item => {
    const isIncome = item.entry_type === 'INCOME';
    const typeBadge = isIncome
      ? `<span class="badge badge-success">Income (Freight)</span>`
      : `<span class="badge badge-warning">Expenditure</span>`;

    const itemAmt = item.amount !== undefined ? item.amount : (isIncome ? item.income_amount : item.expense_amount);
    const amtFormatted = `₹${Number(itemAmt || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
    const description = document.createElement('span');
    description.textContent = item.description || '-';
    const incomeStr = isIncome ? amtFormatted : '-';
    const expenseStr = !isIncome ? amtFormatted : '-';

    const actionBtn = (!isIncome && isMaster && item.reference_id)
      ? `<button class="btn btn-secondary btn-sm" style="color: var(--color-error);" onclick="handleDeleteExpense(${item.reference_id})">Delete</button>`
      : '-';

    return `
      <tr>
        <td>${item.entry_date}</td>
        <td><strong>${item.vehicle_number || '#' + item.vehicle_id}</strong></td>
        <td>${item.firm_name || '-'}</td>
        <td>${typeBadge}</td>
        <td><span class="badge badge-info">${item.category.toUpperCase().replace(/_/g, ' ')}</span></td>
        <td>${description.innerHTML}</td>
        <td>${displayFreightComponent(item.bfdz)}</td>
        <td>${displayFreightComponent(item.fdz)}</td>
        <td style="text-align: right; color: var(--color-success); font-weight: 600;">${incomeStr}</td>
        <td style="text-align: right; color: var(--color-error); font-weight: 600;">${expenseStr}</td>
        <td>${actionBtn}</td>
      </tr>
    `;
  }).join('');
}

async function toggleAddExpenseForm() {
  const card = document.getElementById('card-add-expense');
  if (!card) return;

  const isHidden = card.style.display === 'none' || card.style.display === '';
  card.style.display = isHidden ? 'block' : 'none';

  if (isHidden) {
    // Ensure vehicles are loaded
    if (!state.vehicles || state.vehicles.length === 0) {
      await loadVehicles();
    } else {
      populateVehicleDropdowns();
    }

    const dateInput = document.getElementById('exp-date');
    if (dateInput && !dateInput.value) {
      dateInput.value = new Date().toISOString().split('T')[0];
    }

    // Pre-populate vehicle if selected in filter, otherwise select the first vehicle
    const finFilterVehicle = document.getElementById('fin-filter-vehicle');
    const expVehicle = document.getElementById('exp-vehicle-id');
    if (finFilterVehicle && finFilterVehicle.value && expVehicle) {
      expVehicle.value = finFilterVehicle.value;
      populateExpenseTrips(finFilterVehicle.value);
    } else if (state.vehicles && state.vehicles.length > 0 && expVehicle && !expVehicle.value) {
      expVehicle.value = state.vehicles[0].id;
      populateExpenseTrips(state.vehicles[0].id);
    }

    // Smooth scroll into view so the user definitely sees it
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

async function populateExpenseTrips(vehicleId) {
  const tripSelect = document.getElementById('exp-trip-id');
  if (!tripSelect) return;

  if (!vehicleId) {
    tripSelect.innerHTML = `<option value="">-- No specific trip link --</option>`;
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/tanker-reports?vehicle_id=${vehicleId}`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });
    if (!res.ok) return;

    const trips = await res.json();
    tripSelect.innerHTML = `<option value="">-- No specific trip link --</option>` +
      trips.map(t => `<option value="${t.id}">${t.report_date} – ${t.ul_point} (₹${t.freight})</option>`).join('');
  } catch (err) {
    console.error('Failed to populate trips for vehicle', err);
  }
}

async function handleCreateExpense(e) {
  e.preventDefault();
  const vehicle_id = parseInt(document.getElementById('exp-vehicle-id').value);
  const expense_date = document.getElementById('exp-date').value;
  const category = document.getElementById('exp-category').value;
  const amount = parseFloat(document.getElementById('exp-amount').value);
  const trip_id_val = document.getElementById('exp-trip-id').value;
  const trip_id = trip_id_val ? parseInt(trip_id_val) : null;
  const vendor = document.getElementById('exp-vendor').value.trim() || null;
  const description = document.getElementById('exp-desc').value.trim() || null;

  if (!vehicle_id || isNaN(vehicle_id)) {
    showToast('Please select a vehicle', 'error');
    return;
  }
  if (!amount || amount <= 0) {
    showToast('Please enter a valid expense amount', 'error');
    return;
  }

  const payload = {
    vehicle_id,
    expense_date,
    category,
    amount,
    trip_id,
    vendor,
    description
  };

  try {
    const res = await fetch(`${API_BASE}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${state.token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to record expense');
    }

    const createdExpense = await res.json();
    if (createdExpense && createdExpense.fastag_warning) {
      showToast(createdExpense.fastag_warning, 'warning', 8000);
    } else {
      showToast('Expense recorded successfully!', 'success');
    }
    document.getElementById('form-add-expense').reset();
    toggleAddExpenseForm();
    await loadFinancials();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleDeleteExpense(expenseId) {
  if (!confirm('Are you sure you want to delete this expenditure entry?')) return;

  try {
    const res = await fetch(`${API_BASE}/expenses/${expenseId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to delete expense entry');
    }

    showToast('Expenditure entry deleted', 'info');
    await loadFinancials();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleExportFinancialsExcel() {
  try {
    showToast('Generating Financial Log Book & P&L Excel report...', 'info');

    const fromInput = document.getElementById('fin-date-from');
    const toInput = document.getElementById('fin-date-to');
    const vehInput = document.getElementById('fin-filter-vehicle');
    const firmInput = document.getElementById('fin-filter-firm');

    const dateFrom = fromInput ? fromInput.value : '';
    const dateTo = toInput ? toInput.value : '';
    const vehicleId = vehInput ? vehInput.value : '';
    const firmId = firmInput ? firmInput.value : '';

    const params = new URLSearchParams();
    if (dateFrom) params.append('date_from', dateFrom);
    if (dateTo) params.append('date_to', dateTo);
    if (vehicleId) params.append('vehicle_id', vehicleId);
    if (firmId) params.append('firm_id', firmId);

    const queryString = params.toString() ? `?${params.toString()}` : '';

    const res = await fetch(`${API_BASE}/financials/export${queryString}`, {
      headers: { 'Authorization': `Bearer ${state.token}` }
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to export financial log book');
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VahaanSetu_Financial_LogBook_${dateFrom || 'all'}_to_${dateTo || 'all'}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showToast('Excel report downloaded successfully!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

