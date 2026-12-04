const AUTH_API_URL = (typeof API_ENDPOINTS !== 'undefined' && API_ENDPOINTS.auth) || 'http://localhost:5131/api/auth';
const AUTH_TOKEN_KEY = 'authToken';
const CURRENT_USER_KEY = 'currentUser';

// Clear legacy unauthenticated localStorage keys if present
localStorage.removeItem('currentUser');
localStorage.removeItem('loggedOut');

function isLoginPage() {
    const page = (window.location.pathname.split('/').pop() || '').toLowerCase();
    return page === 'login.html';
}

function getAuthToken() {
    return sessionStorage.getItem(AUTH_TOKEN_KEY);
}

function getCurrentUser() {
    if (!getAuthToken()) {
        return null;
    }
    const userJson = sessionStorage.getItem(CURRENT_USER_KEY);
    if (!userJson) {
        return null;
    }
    try {
        return JSON.parse(userJson);
    } catch {
        return null;
    }
}

function setAuthSession(token, user) {
    if (token) {
        sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    }
    if (user) {
        sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
    }
}

function setCurrentUser(user) {
    if (user) {
        sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
    }
}

function clearAuthSession() {
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem(CURRENT_USER_KEY);
}

function logoutUser() {
    clearAuthSession();
    window.location.href = 'login.html';
}

function requireAuth() {
    const token = getAuthToken();
    const user = getCurrentUser();
    if (!token || !user) {
        clearAuthSession();
        if (!isLoginPage()) {
            window.location.replace('login.html');
        }
        return null;
    }
    return user;
}

async function authFetch(url, options = {}) {
    const token = getAuthToken();
    const headers = new Headers(options.headers || {});
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(url, {
        ...options,
        headers
    });

    if (response.status === 401) {
        clearAuthSession();
        if (!isLoginPage()) {
            window.location.replace('login.html');
        }
    }

    return response;
}

async function verifySession() {
    const token = getAuthToken();
    if (!token) {
        if (!isLoginPage()) {
            window.location.replace('login.html');
        }
        return null;
    }

    try {
        const response = await fetch(`${AUTH_API_URL}/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (response.status === 401) {
            clearAuthSession();
            if (!isLoginPage()) {
                window.location.replace('login.html');
            }
            return null;
        }

        if (response.ok) {
            const user = await response.json();
            setCurrentUser(user);
            if (typeof updateHeaderAuth === 'function') {
                updateHeaderAuth();
            }
            if (isLoginPage()) {
                window.location.replace('index.html');
            }
            return user;
        }
    } catch {
        // Keep session on temporary network errors; next API call will report connectivity status.
    }

    return getCurrentUser();
}

// Enforce login immediately on every page except login.html
if (!isLoginPage()) {
    if (!getAuthToken() || !getCurrentUser()) {
        clearAuthSession();
        window.location.replace('login.html');
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            verifySession();
        });
    }
} else if (getAuthToken()) {
    document.addEventListener('DOMContentLoaded', () => {
        verifySession();
    });
}
