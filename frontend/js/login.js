const USERS_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.users) || 'http://localhost:5131/api/users';
const LOGIN_API_URL = `${(typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.auth) || 'http://localhost:5131/api/auth'}/login`;

function showMessage(text, isError) {
    const box = document.getElementById('authMessage');
    if (!box) return;
    box.textContent = text;
    box.className = `auth-message ${isError ? 'error' : 'success'}`;
    box.classList.remove('is-hidden');
}

function validatePassword(password) {
    if (!password) {
        return 'Password is required.';
    }

    const missing = [];
    if (password.length < 8) {
        missing.push('at least 8 characters');
    }
    if (!/[A-Z]/.test(password)) {
        missing.push('at least 1 uppercase letter');
    }
    if (!/[a-z]/.test(password)) {
        missing.push('at least 1 lowercase letter');
    }
    if (!/[0-9]/.test(password)) {
        missing.push('at least 1 number');
    }

    if (missing.length === 0) {
        return null;
    }

    if (missing.length === 1) {
        return `Password must contain ${missing[0]}.`;
    }

    const last = missing.pop();
    return `Password must contain ${missing.join(', ')} and ${last}.`;
}

function initAuthTabs() {
    const tabLoginBtn = document.getElementById('tabLoginBtn');
    const tabRegisterBtn = document.getElementById('tabRegisterBtn');
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');
    const messageBox = document.getElementById('authMessage');

    if (!tabLoginBtn || !tabRegisterBtn) return;

    tabLoginBtn.addEventListener('click', () => {
        tabLoginBtn.classList.add('active');
        tabRegisterBtn.classList.remove('active');
        if (loginForm) loginForm.classList.remove('is-hidden');
        if (registerForm) registerForm.classList.add('is-hidden');
        if (messageBox) messageBox.classList.add('is-hidden');
    });

    tabRegisterBtn.addEventListener('click', () => {
        tabRegisterBtn.classList.add('active');
        tabLoginBtn.classList.remove('active');
        if (registerForm) registerForm.classList.remove('is-hidden');
        if (loginForm) loginForm.classList.add('is-hidden');
        if (messageBox) messageBox.classList.add('is-hidden');
    });
}

function initAuthForms() {
    const registerForm = document.getElementById('registerForm');
    if (registerForm) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const usernameInput = document.getElementById('registerUsername');
            const emailInput = document.getElementById('registerEmail');
            const passwordInput = document.getElementById('registerPassword');

            const username = usernameInput ? usernameInput.value.trim() : '';
            const email = emailInput ? emailInput.value.trim() : '';
            const password = passwordInput ? passwordInput.value : '';

            const passwordError = validatePassword(password);
            if (passwordError) {
                showMessage(passwordError, true);
                return;
            }

            try {
                const response = await fetch(USERS_API_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        username,
                        email,
                        password
                    })
                });

                if (!response.ok) {
                    let errText = await response.text();
                    try {
                        const parsed = JSON.parse(errText);
                        if (parsed.errors) {
                            const messages = [];
                            for (const key in parsed.errors) {
                                if (Array.isArray(parsed.errors[key])) {
                                    messages.push(parsed.errors[key].join(' '));
                                }
                            }
                            if (messages.length > 0) {
                                errText = messages.join(' ');
                            }
                        } else if (parsed.title) {
                            errText = parsed.title;
                        }
                    } catch {
                    }
                    showMessage(errText || 'Registration failed. Try again.', true);
                    return;
                }

                const authData = await response.json();
                if (typeof setAuthSession === 'function') {
                    setAuthSession(authData.token, authData.user);
                }
                showMessage('Account created successfully! Redirecting...', false);
                setTimeout(() => {
                    window.location.href = 'user.html';
                }, 1000);
            } catch {
                showMessage('Unable to connect to the server. Please try again in a moment.', true);
            }
        });
    }

    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const emailInput = document.getElementById('loginEmail');
            const passwordInput = document.getElementById('loginPassword');

            const email = emailInput ? emailInput.value.trim() : '';
            const password = passwordInput ? passwordInput.value : '';

            if (!email || !password) {
                showMessage('Email and password are required.', true);
                return;
            }

            try {
                const response = await fetch(LOGIN_API_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, password })
                });

                if (!response.ok) {
                    let errText = await response.text();
                    try {
                        const parsed = JSON.parse(errText);
                        if (parsed.title) {
                            errText = parsed.title;
                        }
                    } catch {
                    }
                    showMessage(errText || 'Invalid email or password.', true);
                    return;
                }

                const authData = await response.json();
                if (typeof setAuthSession === 'function') {
                    setAuthSession(authData.token, authData.user);
                }
                showMessage('Logged in successfully! Redirecting...', false);
                setTimeout(() => {
                    window.location.href = 'index.html';
                }, 800);
            } catch {
                showMessage('Unable to connect to the server. Please try again in a moment.', true);
            }
        });
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initAuthTabs();
    initAuthForms();
});
