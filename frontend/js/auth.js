import { API_ENDPOINTS } from './config.js';

const AUTH_API_URL = API_ENDPOINTS.auth;
const AUTH_TOKEN_KEY = 'authToken';
const CURRENT_USER_KEY = 'currentUser';

// Clear legacy unauthenticated localStorage keys if present
localStorage.removeItem('currentUser');
localStorage.removeItem('loggedOut');

function notifyAuthUpdated(user) {
    window.dispatchEvent(new CustomEvent('auth:updated', { detail: user }));
}

function isLoginPage() {
    const page = (window.location.pathname.split('/').pop() || '').toLowerCase();
    return page === 'login.html';
}

export function getAuthToken() {
    return sessionStorage.getItem(AUTH_TOKEN_KEY);
}

export function getCurrentUser() {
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

export function setAuthSession(token, user) {
    if (token) {
        sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    }
    if (user) {
        sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
    }
    notifyAuthUpdated(user || getCurrentUser());
}

export function setCurrentUser(user) {
    if (user) {
        sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(user));
        notifyAuthUpdated(user);
    }
}

export function clearAuthSession() {
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem(CURRENT_USER_KEY);
    notifyAuthUpdated(null);
}

export function logoutUser() {
    clearAuthSession();
    window.location.href = 'login.html';
}

export function requireAuth() {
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

export async function authFetch(url, options = {}) {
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

export async function verifySession() {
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
            if (isLoginPage()) {
                window.location.replace('index.html');
            }
            return user;
        }
    } catch {
        // Keep current session on temporary network errors.
    }

    return getCurrentUser();
}

function runOnReady(fn) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
        fn();
    }
}

// Enforce login immediately on every page except login.html
if (!isLoginPage()) {
    if (!getAuthToken() || !getCurrentUser()) {
        clearAuthSession();
        window.location.replace('login.html');
    } else {
        runOnReady(() => verifySession());
    }
} else if (getAuthToken()) {
    runOnReady(() => verifySession());
}
