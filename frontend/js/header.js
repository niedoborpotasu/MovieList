import { getCurrentUser, logoutUser } from './auth.js';

let closeMenuListenersAttached = false;

function closeAvatarMenu() {
    const dropdown = document.querySelector('.avatar-dropdown');
    const trigger = document.querySelector('.avatar-menu-trigger');
    if (dropdown) dropdown.classList.remove('is-open');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
}

function attachGlobalCloseListeners() {
    if (closeMenuListenersAttached) return;
    closeMenuListenersAttached = true;

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.avatar-menu')) {
            closeAvatarMenu();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeAvatarMenu();
        }
    });
}

export function updateHeaderAuth() {
    const navActions = document.querySelector('.nav-actions');
    if (!navActions) return;

    const user = getCurrentUser();
    navActions.replaceChildren();

    if (user) {
        const menu = document.createElement('div');
        menu.className = 'avatar-menu';

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'avatar-menu-trigger';
        trigger.setAttribute('aria-haspopup', 'menu');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-label', 'Account menu');

        const img = document.createElement('img');
        img.src = user.avatarUrl || 'img/user_pfp.png';
        img.className = 'user-logo';
        img.alt = user.username || 'Profile';
        trigger.appendChild(img);

        const dropdown = document.createElement('div');
        dropdown.className = 'avatar-dropdown';
        dropdown.setAttribute('role', 'menu');

        const headerInfo = document.createElement('div');
        headerInfo.className = 'avatar-dropdown-header';
        headerInfo.textContent = user.username || 'Account';
        dropdown.appendChild(headerInfo);

        const profileLink = document.createElement('a');
        profileLink.href = 'user.html';
        profileLink.className = 'avatar-dropdown-item';
        profileLink.setAttribute('role', 'menuitem');
        profileLink.textContent = 'Profile';
        dropdown.appendChild(profileLink);

        if (user.isAdmin) {
            const adminLink = document.createElement('a');
            adminLink.href = 'admin.html';
            adminLink.className = 'avatar-dropdown-item is-admin';
            adminLink.setAttribute('role', 'menuitem');
            adminLink.textContent = 'Admin Panel';
            dropdown.appendChild(adminLink);
        }

        const divider = document.createElement('div');
        divider.className = 'avatar-dropdown-divider';
        dropdown.appendChild(divider);

        const logoutBtn = document.createElement('button');
        logoutBtn.type = 'button';
        logoutBtn.className = 'avatar-dropdown-item is-logout';
        logoutBtn.setAttribute('role', 'menuitem');
        logoutBtn.textContent = 'Log out';
        logoutBtn.addEventListener('click', () => {
            closeAvatarMenu();
            logoutUser();
        });
        dropdown.appendChild(logoutBtn);

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = dropdown.classList.toggle('is-open');
            trigger.setAttribute('aria-expanded', String(isOpen));
        });

        menu.append(trigger, dropdown);
        navActions.appendChild(menu);
        attachGlobalCloseListeners();
    } else {
        const link = document.createElement('a');
        link.href = 'login.html';
        link.className = 'btn-signin';
        link.textContent = 'Sign In';
        navActions.appendChild(link);
    }

    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    const navLinks = document.querySelectorAll('.nav-links a');
    for (const link of navLinks) {
        link.classList.toggle('active', link.getAttribute('href') === currentPage);
    }
}

export async function loadHeader() {
    const headerElement = document.getElementById('main-header');
    if (!headerElement) return;

    try {
        const response = await fetch('header.html');
        if (!response.ok) {
            throw new Error(`Failed to load header: ${response.status}`);
        }
        const data = await response.text();
        headerElement.innerHTML = data;
        updateHeaderAuth();
    } catch (error) {
        console.error('Error loading header:', error);
    }
}

window.addEventListener('auth:updated', updateHeaderAuth);

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadHeader, { once: true });
} else {
    loadHeader();
}
