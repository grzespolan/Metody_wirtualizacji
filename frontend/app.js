// Przechowywanie listy certyfikatów do edycji
let currentCertificates = [];

// --- AUTORYZACJA (JWT / TRYB READ-ONLY) ---
function getAuthToken() {
    return localStorage.getItem('tls_access_token');
}

function getAuthUsername() {
    return localStorage.getItem('tls_username');
}

function isLoggedIn() {
    return Boolean(getAuthToken());
}

function getAuthHeaders(includeJson = false) {
    const headers = {};
    if (includeJson) {
        headers['Content-Type'] = 'application/json';
    }
    const token = getAuthToken();
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
}

function updateAuthUI() {
    const logged = isLoggedIn();
    const statusLabel = document.getElementById('authStatusLabel');
    const loginOpenBtn = document.getElementById('loginOpenBtn');

    document.querySelectorAll('.auth-only').forEach(el => {
        el.style.display = logged ? '' : 'none';
    });
    document.querySelectorAll('.guest-only').forEach(el => {
        el.style.display = logged ? 'none' : '';
    });

    if (logged) {
        statusLabel.textContent = `Zalogowany: ${getAuthUsername()}`;
        statusLabel.className = 'logged-badge';
        statusLabel.style.display = '';
        loginOpenBtn.style.display = 'none';
    } else {
        statusLabel.textContent = '';
        statusLabel.style.display = 'none';
        loginOpenBtn.style.display = '';
    }
}

function handleLogin(event) {
    event.preventDefault();
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;

    fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
    })
        .then(async res => {
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.detail || 'Błąd logowania');
            }
            return data;
        })
        .then(data => {
            localStorage.setItem('tls_access_token', data.access_token);
            localStorage.setItem('tls_username', data.username);
            document.getElementById('loginForm').reset();
            updateAuthUI();
            switchView('certificates');
            setStatus(`Zalogowano pomyślnie jako ${data.username}. Pełny dostęp odblokowany!`);
        })
        .catch(err => setStatus('Błąd logowania: ' + err.message, true, true));
}

function handleRegister(event) {
    event.preventDefault();
    const username = document.getElementById('regUsername').value.trim();
    const password = document.getElementById('regPassword').value;

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
    if (!passwordRegex.test(password)) {
        setStatus('Hasło musi mieć min. 8 znaków, w tym wielką literę, małą literę i cyfrę.', true, true);
        return;
    }

    fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
    })
        .then(async res => {
            const data = await res.json();
            if (!res.ok) {
                const msg = (data.errors && data.errors[0]?.msg) || data.detail || 'Błąd rejestracji';
                throw new Error(msg);
            }
            return data;
        })
        .then(data => {
            document.getElementById('registerForm').reset();
            switchView('login');
            setStatus(`Konto "${data.username}" zostało utworzone! Możesz się teraz zalogować.`, false, true);
        })
        .catch(err => setStatus('Błąd rejestracji: ' + err.message, true, true));
}

function handleLogout(expired = false) {
    localStorage.removeItem('tls_access_token');
    localStorage.removeItem('tls_username');
    cancelEditCertificate();
    updateAuthUI();
    if (expired) {
        setStatus('Sesja wygasła – zaloguj się ponownie.', true);
        switchView('login');
    } else {
        setStatus('Wylogowano.');
        switchView('certificates');
    }
}

// --- PRZEŁĄCZANIE EKRANÓW (WIDOKÓW) ---
function switchView(viewName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

    const statusEl = document.getElementById('statusMessage');
    if (statusEl) {
        statusEl.style.display = (viewName === 'login' || viewName === 'register') ? 'none' : '';
    }

    if (viewName === 'issuers') {
        document.getElementById('view-issuers').classList.add('active');
        document.getElementById('navIssuers').classList.add('active');
        window.location.hash = 'issuers';
        loadIssuers();
    } else if (viewName === 'history') {
        if (!isLoggedIn()) {
            switchView('login');
            setStatus('Historia zmian wymaga zalogowania.', true);
            return;
        }
        document.getElementById('view-history').classList.add('active');
        document.getElementById('navHistory').classList.add('active');
        window.location.hash = 'history';
        loadHistory();
    } else if (viewName === 'login') {
        document.getElementById('view-login').classList.add('active');
        window.location.hash = 'login';
    } else if (viewName === 'register') {
        document.getElementById('view-register').classList.add('active');
        window.location.hash = 'register';
    } else {
        document.getElementById('view-certificates').classList.add('active');
        document.getElementById('navCertificates').classList.add('active');
        window.location.hash = 'certificates';
        loadCertificates();
        loadIssuersDropdown();
    }
}

function setStatus(text, isError = false, forceShow = false) {
    const el = document.getElementById('statusMessage');
    el.textContent = text;
    el.style.color = isError ? '#f87171' : '#4ade80';
    if (forceShow) {
        el.style.display = '';
    }
}

// --- POBIERANIE CERTYFIKATÓW (API - publiczne, Read-Only) ---
function loadCertificates() {
    fetch('/api/certificates')
        .then(res => {
            if (!res.ok) throw new Error('Błąd HTTP ' + res.status);
            return res.json();
        })
        .then(data => {
            currentCertificates = data;
            const logged = isLoggedIn();
            setStatus('Pomyślnie pobrano ' + data.length + ' certyfikat(ów) z backendu (JSON)');
            const tbody = document.getElementById('certList');
            tbody.innerHTML = '';

            if (data.length === 0) {
                tbody.innerHTML = `<tr><td colspan="${logged ? 6 : 5}" style="text-align:center; color:#94a3b8;">Brak certyfikatów w bazie.</td></tr>`;
                return;
            }

            data.forEach(item => {
                const tr = document.createElement('tr');
                let badgeClass = 'badge-valid';
                let statusText = `Ważny (${item.days_left} dni)`;

                if (item.status === 'warning') {
                    badgeClass = 'badge-warning';
                    statusText = item.days_left === 0 ? 'Wygasa dzisiaj!' : `Wygasa za ${item.days_left} dni`;
                } else if (item.status === 'expired') {
                    badgeClass = 'badge-expired';
                    const daysAgo = Math.abs(item.days_left);
                    statusText = `Wygasł (${daysAgo} ${daysAgo === 1 ? 'dzień' : 'dni'} temu)`;
                }

                const actionsHtml = logged
                    ? `<td class="actions-cell">
                           <button class="btn-history" onclick="openCertificateHistory(${item.id})">Historia</button>
                           <button class="btn-edit" onclick="openEditCertificate(${item.id})">Edytuj</button>
                           <button class="btn-delete" onclick="handleDeleteCertificate(${item.id})">Usuń</button>
                       </td>`
                    : '';

                tr.innerHTML = `
                    <td>${item.id}</td>
                    <td><strong>${item.domain}</strong></td>
                    <td>${item.issuer_name || '<em style="color:#64748b;">Brak</em>'}</td>
                    <td>${item.valid_until}</td>
                    <td><span class="badge ${badgeClass}">${statusText}</span></td>
                    ${actionsHtml}
                `;
                tbody.appendChild(tr);
            });
        })
        .catch(err => setStatus('Błąd pobierania certyfikatów: ' + err.message, true));
}

// --- POBIERANIE WYSTAWCÓW (API - publiczne, Read-Only) ---
function loadIssuers() {
    fetch('/api/issuers')
        .then(res => {
            if (!res.ok) throw new Error('Błąd HTTP ' + res.status);
            return res.json();
        })
        .then(data => {
            const logged = isLoggedIn();
            setStatus('Pomyślnie pobrano ' + data.length + ' wystawców z backendu (JSON)');
            const tbody = document.getElementById('issuerList');
            tbody.innerHTML = '';

            if (data.length === 0) {
                tbody.innerHTML = `<tr><td colspan="${logged ? 4 : 3}" style="text-align:center; color:#94a3b8;">Brak zarejestrowanych wystawców.</td></tr>`;
                return;
            }

            data.forEach(item => {
                const tr = document.createElement('tr');
                const websiteLink = item.website ? `<a class="external-link" href="${item.website}" target="_blank">${item.website}</a>` : '<em style="color:#64748b;">Brak</em>';
                const actionsHtml = logged
                    ? `<td class="actions-cell">
                           <button class="btn-delete" onclick="handleDeleteIssuer(${item.id})">Usuń</button>
                       </td>`
                    : '';
                tr.innerHTML = `
                    <td>${item.id}</td>
                    <td><strong>${item.name}</strong></td>
                    <td>${websiteLink}</td>
                    ${actionsHtml}
                `;
                tbody.appendChild(tr);
            });
        })
        .catch(err => setStatus('Błąd pobierania wystawców: ' + err.message, true));
}

// --- POBIERANIE HISTORII ZMIAN (API - wymaga logowania) ---
function renderHistoryTable(data, statusText) {
    setStatus(statusText);
    const tbody = document.getElementById('historyList');
    tbody.innerHTML = '';

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#94a3b8;">Brak zarejestrowanych zmian w historii.</td></tr>';
        return;
    }

    data.forEach(item => {
        const tr = document.createElement('tr');
        const dateFormatted = item.changed_at ? item.changed_at.replace('T', ' ').substring(0, 19) : '-';

        let actionBadge = 'badge-valid';
        if (item.action === 'UPDATED') actionBadge = 'badge-updated';
        if (item.action === 'DELETED') actionBadge = 'badge-expired';

        tr.innerHTML = `
            <td style="white-space: nowrap; color: #94a3b8;">${dateFormatted}</td>
            <td><span class="badge ${actionBadge}">${item.action}</span></td>
            <td><strong>${item.domain}</strong></td>
            <td>${item.changed_by}</td>
            <td style="color: #cbd5e1; font-size: 0.9rem;">${item.details || '-'}</td>
        `;
        tbody.appendChild(tr);
    });
}

function loadHistory() {
    document.getElementById('historyTitle').textContent = 'Historia zmian (Audit Log)';
    document.getElementById('showAllHistoryBtn').style.display = 'none';

    fetch('/api/history', {
        headers: getAuthHeaders(false)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            if (!res.ok) throw new Error('Błąd HTTP ' + res.status);
            return res.json();
        })
        .then(data => renderHistoryTable(data, 'Pomyślnie pobrano ' + data.length + ' wpis(ów) z historii zmian'))
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') {
                setStatus('Błąd pobierania historii: ' + err.message, true);
            }
        });
}

function openCertificateHistory(id) {
    if (!isLoggedIn()) {
        switchView('login');
        setStatus('Historia zmian wymaga zalogowania.', true);
        return;
    }

    const cert = currentCertificates.find(c => c.id === id);
    const label = cert ? `${cert.domain} (ID: ${id})` : `ID: ${id}`;

    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('view-history').classList.add('active');
    document.getElementById('navHistory').classList.add('active');

    document.getElementById('historyTitle').textContent = `Historia zmian: ${label}`;
    document.getElementById('showAllHistoryBtn').style.display = '';

    fetch(`/api/certificates/${id}/history`, {
        headers: getAuthHeaders(false)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            if (!res.ok) throw new Error('Błąd HTTP ' + res.status);
            return res.json();
        })
        .then(data => renderHistoryTable(data, `Historia dla ${label}: ${data.length} wpis(ów)`))
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') {
                setStatus('Błąd pobierania historii certyfikatu: ' + err.message, true);
            }
        });
}

// --- POBIERANIE WYSTAWCÓW DO SELECT W FORMULARZACH ---
function loadIssuersDropdown() {
    fetch('/api/issuers')
        .then(res => res.json())
        .then(data => {
            const selects = [document.getElementById('certIssuer'), document.getElementById('editCertIssuer')];
            selects.forEach(select => {
                if (!select) return;
                const currentVal = select.value;
                select.innerHTML = '<option value="">-- Brak / Nieznany --</option>';
                data.forEach(iss => {
                    const opt = document.createElement('option');
                    opt.value = iss.id;
                    opt.textContent = `${iss.name}`;
                    select.appendChild(opt);
                });
                if (currentVal) select.value = currentVal;
            });
        })
        .catch(() => { });
}

// --- DODAWANIE CERTYFIKATU (POST /api/certificates) ---
function handleAddCertificate(event) {
    event.preventDefault();
    const domain = document.getElementById('certDomain').value.trim();
    const issuerIdVal = document.getElementById('certIssuer').value;
    const validUntil = document.getElementById('certValidUntil').value;

    const payload = {
        domain: domain,
        valid_until: validUntil,
        issuer_id: issuerIdVal ? parseInt(issuerIdVal, 10) : null
    };

    fetch('/api/certificates', {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.detail || 'Błąd zapisu certyfikatu');
            }
            return data;
        })
        .then(() => {
            setStatus(`Pomyślnie dodano nowy certyfikat (${getAuthUsername()})!`);
            document.getElementById('addCertForm').reset();
            loadCertificates();
        })
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') setStatus('Błąd: ' + err.message, true);
        });
}

// --- EDYCJA CERTYFIKATU (PUT /api/certificates/{id}) ---
function openEditCertificate(id) {
    const cert = currentCertificates.find(c => c.id === id);
    if (!cert) return;

    document.getElementById('editCertId').value = cert.id;
    document.getElementById('editCertIdLabel').textContent = cert.id;
    document.getElementById('editCertDomain').value = cert.domain;
    document.getElementById('editCertValidUntil').value = cert.valid_until;
    document.getElementById('editCertIssuer').value = cert.issuer_id || '';

    const editCard = document.getElementById('editCertCard');
    editCard.style.display = 'block';
    editCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function cancelEditCertificate() {
    document.getElementById('editCertCard').style.display = 'none';
    document.getElementById('editCertForm').reset();
}

function handleUpdateCertificate(event) {
    event.preventDefault();
    const id = document.getElementById('editCertId').value;
    const domain = document.getElementById('editCertDomain').value.trim();
    const issuerIdVal = document.getElementById('editCertIssuer').value;
    const validUntil = document.getElementById('editCertValidUntil').value;

    const payload = {
        domain: domain,
        valid_until: validUntil,
        issuer_id: issuerIdVal ? parseInt(issuerIdVal, 10) : null
    };

    fetch(`/api/certificates/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.detail || 'Błąd aktualizacji certyfikatu');
            }
            return data;
        })
        .then(() => {
            setStatus(`Zaktualizowano certyfikat ID ${id} (${getAuthUsername()})!`);
            cancelEditCertificate();
            loadCertificates();
        })
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') setStatus('Błąd edycji: ' + err.message, true);
        });
}

// --- USUWANIE CERTYFIKATU (DELETE /api/certificates/{id}) ---
function handleDeleteCertificate(id) {
    if (!confirm(`Czy na pewno chcesz usunąć certyfikat o ID ${id}?`)) {
        return;
    }

    fetch(`/api/certificates/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(false)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.detail || 'Błąd usuwania');
            }
            return data;
        })
        .then(data => {
            setStatus(`${data.message} (${getAuthUsername()})`);
            loadCertificates();
        })
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') setStatus('Błąd usuwania: ' + err.message, true);
        });
}

// --- DODAWANIE WYSTAWCY (POST /api/issuers) ---
function handleAddIssuer(event) {
    event.preventDefault();
    const name = document.getElementById('issuerName').value.trim();
    const website = document.getElementById('issuerWebsite').value.trim();

    const payload = {
        name: name,
        website: website || null
    };

    fetch('/api/issuers', {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify(payload)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.detail || 'Błąd zapisu wystawcy');
            }
            return data;
        })
        .then(() => {
            setStatus('Pomyślnie dodano nowego wystawcę!');
            document.getElementById('addIssuerForm').reset();
            loadIssuers();
            loadIssuersDropdown();
        })
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') setStatus('Błąd: ' + err.message, true);
        });
}

// --- USUWANIE WYSTAWCY (DELETE /api/issuers/{id}) ---
function handleDeleteIssuer(id) {
    if (!confirm(`Czy na pewno chcesz usunąć wystawcę o ID ${id}?`)) {
        return;
    }

    fetch(`/api/issuers/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(false)
    })
        .then(async res => {
            if (res.status === 401) {
                handleLogout(true);
                throw new Error('Brak autoryzacji');
            }
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.detail || 'Błąd usuwania wystawcy');
            }
            return data;
        })
        .then(data => {
            setStatus(data.message);
            loadIssuers();
            loadIssuersDropdown();
        })
        .catch(err => {
            if (err.message !== 'Brak autoryzacji') setStatus('Błąd usuwania wystawcy: ' + err.message, true);
        });
}

// Inicjalizacja widoku na podstawie adresu hash
window.addEventListener('DOMContentLoaded', () => {
    updateAuthUI();

    if (window.location.hash === '#issuers') {
        switchView('issuers');
    } else if (window.location.hash === '#history') {
        switchView('history');
    } else if (window.location.hash === '#login') {
        switchView('login');
    } else if (window.location.hash === '#register') {
        switchView('register');
    } else {
        switchView('certificates');
    }
});
