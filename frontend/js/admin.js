import { API_ENDPOINTS } from './config.js';
import { getCurrentUser, authFetch, verifySession } from './auth.js';
import './header.js';
import { showConfirmModal } from './confirm-modal.js';

const ADMIN_API_URL = API_ENDPOINTS.admin;

let cachedStats = null;
let cachedUsers = [];
let statusTimeout = null;

function showStatusMessage(text, isError = false) {
    const el = document.getElementById('adminStatusMsg');
    if (!el) return;

    clearTimeout(statusTimeout);
    el.textContent = text;
    el.className = `friends-status-msg ${isError ? 'error' : 'success'}`;
    el.classList.remove('is-hidden');

    statusTimeout = setTimeout(() => {
        el.classList.add('is-hidden');
    }, 3000);
}

function setEmptyMessage(text) {
    const grid = document.getElementById('adminListGrid');
    const emptyEl = document.getElementById('adminEmptyMsg');
    if (grid) grid.replaceChildren();
    if (emptyEl) {
        emptyEl.textContent = text;
        emptyEl.classList.remove('is-hidden');
    }
}

function clearEmptyMessage() {
    const emptyEl = document.getElementById('adminEmptyMsg');
    if (emptyEl) {
        emptyEl.textContent = '';
        emptyEl.classList.add('is-hidden');
    }
}

function renderStats(stats) {
    const grid = document.getElementById('adminStatsGrid');
    if (!grid || !stats) return;

    const activeUsers = Math.max(0, stats.totalUsers - stats.deactivatedUsers);
    const deactivatedText = stats.deactivatedUsers > 0 ? ` • ${stats.deactivatedUsers} deactivated` : '';
    const cardsData = [
        {
            label: 'Active Users',
            value: activeUsers,
            sub: `${stats.adminUsers} admin${stats.adminUsers === 1 ? '' : 's'}${deactivatedText}`
        },
        {
            label: 'User Rankings',
            value: stats.activeRankings,
            sub: `${stats.totalRankingEntries} total ${stats.totalRankingEntries === 1 ? 'entry' : 'entries'}`
        },
        {
            label: 'Unique Titles in Rankings',
            value: stats.totalMediaItems,
            sub: `${stats.uniqueMovies} movies • ${stats.uniqueSeries} series`
        }
    ];

    const cards = cardsData.map((c) => {
        const card = document.createElement('div');
        card.className = 'admin-stat-card';

        const label = document.createElement('span');
        label.className = 'admin-stat-label';
        label.textContent = c.label;

        const val = document.createElement('strong');
        val.className = 'admin-stat-value';
        val.textContent = String(c.value);

        const sub = document.createElement('span');
        sub.className = 'admin-stat-sub';
        sub.textContent = c.sub;

        card.append(label, val, sub);
        return card;
    });

    grid.replaceChildren(...cards);
}

function renderUsers() {
    const grid = document.getElementById('adminListGrid');
    const searchInput = document.getElementById('adminSearchInput');
    const usersCountEl = document.getElementById('adminUsersCount');
    if (!grid) return;

    if (usersCountEl) usersCountEl.textContent = String(cachedUsers.length);

    const filter = searchInput ? searchInput.value.toLowerCase().trim() : '';
    const me = getCurrentUser();

    const list = cachedUsers.filter((u) => {
        if (!filter) return true;
        return u.username.toLowerCase().includes(filter)
            || u.email.toLowerCase().includes(filter);
    });

    if (list.length === 0) {
        setEmptyMessage('No users match your search.');
        return;
    }

    clearEmptyMessage();
    const currentAdminEntry = me ? cachedUsers.find((u) => u.id === me.id) : null;
    const amIRootAdmin = Boolean(currentAdminEntry && currentAdminEntry.isRootAdmin);

    const cards = list.map((user) => {
        const isMe = me && user.id === me.id;
        const isActive = user.isActive !== false;
        const isRootAdmin = Boolean(user.isRootAdmin);
        const canManage = !isMe && !isRootAdmin && (!user.isAdmin || amIRootAdmin);

        const card = document.createElement('div');
        card.className = `friend-card-full admin-item-card ${isActive ? '' : 'is-deactivated'}`.trim();

        const avatar = document.createElement('img');
        avatar.src = user.avatarUrl || 'img/user_pfp.png';
        avatar.className = 'friend-avatar-lg';
        avatar.alt = user.username;

        const details = document.createElement('div');
        details.className = 'friend-details';

        const titleRow = document.createElement('div');
        titleRow.className = 'friend-title-row';

        const h3 = document.createElement('h3');
        h3.textContent = user.username;
        titleRow.appendChild(h3);

        const roleTag = document.createElement('span');
        roleTag.className = `friend-tag ${user.isAdmin ? 'is-accent' : ''}`.trim();
        roleTag.textContent = isRootAdmin ? 'Root Admin' : (user.isAdmin ? 'Admin' : 'User');
        titleRow.appendChild(roleTag);

        if (!isActive) {
            const inactiveTag = document.createElement('span');
            inactiveTag.className = 'friend-tag is-danger';
            inactiveTag.textContent = 'Deactivated';
            titleRow.appendChild(inactiveTag);
        }

        if (isMe) {
            const youTag = document.createElement('span');
            youTag.className = 'friend-tag';
            youTag.textContent = 'You';
            titleRow.appendChild(youTag);
        }

        const emailP = document.createElement('p');
        emailP.className = 'friend-bio';
        emailP.textContent = user.email;

        const meta = document.createElement('div');
        meta.className = 'friend-meta';
        const joinedDate = new Date(user.createdAt).toLocaleDateString();
        for (const text of [
            `${user.rankingCount} titles`,
            `${user.friendsCount} friends`,
            `Ranking: ${user.rankingVisibility}`,
            `Joined ${joinedDate}`
        ]) {
            const span = document.createElement('span');
            span.textContent = text;
            meta.appendChild(span);
        }

        details.append(titleRow, emailP, meta);

        const actions = document.createElement('div');
        actions.className = 'friend-card-actions';

        if (isActive) {
            const profileLink = document.createElement('a');
            profileLink.href = isMe ? 'user.html' : `user.html?id=${encodeURIComponent(user.id)}`;
            profileLink.className = 'btn-primary';
            profileLink.textContent = 'Show Profile';
            actions.appendChild(profileLink);
        }

        if (canManage) {
            if (isActive) {
                const roleBtn = document.createElement('button');
                roleBtn.type = 'button';
                roleBtn.className = user.isAdmin ? 'btn-secondary' : 'btn-accent';
                roleBtn.textContent = user.isAdmin ? 'Remove Admin' : 'Make Admin';
                roleBtn.addEventListener('click', () => handleToggleRole(user));
                actions.appendChild(roleBtn);

                const deactivateBtn = document.createElement('button');
                deactivateBtn.type = 'button';
                deactivateBtn.className = 'btn-danger';
                deactivateBtn.textContent = 'Deactivate';
                deactivateBtn.addEventListener('click', () => handleToggleStatus(user, false));
                actions.appendChild(deactivateBtn);
            } else {
                const activateBtn = document.createElement('button');
                activateBtn.type = 'button';
                activateBtn.className = 'btn-accent';
                activateBtn.textContent = 'Activate';
                activateBtn.addEventListener('click', () => handleToggleStatus(user, true));
                actions.appendChild(activateBtn);

                const deleteBtn = document.createElement('button');
                deleteBtn.type = 'button';
                deleteBtn.className = 'btn-danger';
                deleteBtn.textContent = 'Delete Permanently';
                deleteBtn.addEventListener('click', () => handleDeleteUser(user));
                actions.appendChild(deleteBtn);
            }
        }

        card.append(avatar, details, actions);
        return card;
    });

    grid.replaceChildren(...cards);
}

async function handleToggleRole(user) {
    const nextIsAdmin = !user.isAdmin;
    const confirmed = await showConfirmModal({
        title: nextIsAdmin ? 'Grant admin role' : 'Remove admin role',
        message: nextIsAdmin
            ? `Give admin privileges to ${user.username}?`
            : `Remove admin privileges from ${user.username}?`,
        confirmText: nextIsAdmin ? 'Make Admin' : 'Remove Admin',
        danger: !nextIsAdmin
    });

    if (!confirmed) return;

    try {
        const res = await authFetch(`${ADMIN_API_URL}/users/${user.id}/role`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isAdmin: nextIsAdmin })
        });

        if (!res.ok) {
            const err = await res.text();
            throw new Error(err || 'Failed to update role.');
        }

        showStatusMessage(`${user.username} is now ${nextIsAdmin ? 'an Admin' : 'a regular User'}.`);
        await refreshAll();
    } catch (err) {
        showStatusMessage(err.message || 'Failed to update role.', true);
    }
}

async function handleToggleStatus(user, nextIsActive) {
    const confirmed = await showConfirmModal({
        title: nextIsActive ? 'Activate user account' : 'Deactivate user account',
        message: nextIsActive
            ? `Restore access for ${user.username}? They will be able to sign in again.`
            : `Deactivate ${user.username} (${user.email})? They will be logged out, blocked from signing in, and hidden from Find Users. You can reactivate them later.`,
        confirmText: nextIsActive ? 'Activate' : 'Deactivate',
        danger: !nextIsActive
    });

    if (!confirmed) return;

    try {
        const res = await authFetch(`${ADMIN_API_URL}/users/${user.id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isActive: nextIsActive })
        });

        if (!res.ok) {
            const err = await res.text();
            throw new Error(err || 'Failed to update account status.');
        }

        showStatusMessage(nextIsActive ? `Activated ${user.username}.` : `Deactivated ${user.username}.`);
        await refreshAll();
    } catch (err) {
        showStatusMessage(err.message || 'Failed to update account status.', true);
    }
}

async function handleDeleteUser(user) {
    const confirmed = await showConfirmModal({
        title: 'Permanently delete user',
        message: `This will IRREVERSIBLY delete ${user.username} (${user.email}) along with all of their rankings, reviews, season/episode ratings, and friendships.`,
        confirmText: 'Delete Permanently',
        danger: true,
        requireInputMatch: user.username,
        inputLabel: `Type "${user.username}" below to confirm permanent deletion:`
    });

    if (!confirmed) return;

    try {
        const res = await authFetch(`${ADMIN_API_URL}/users/${user.id}`, {
            method: 'DELETE'
        });

        if (!res.ok) {
            const err = await res.text();
            throw new Error(err || 'Failed to delete user.');
        }

        showStatusMessage(`Deleted user ${user.username}.`);
        await refreshAll();
    } catch (err) {
        showStatusMessage(err.message || 'Failed to delete user.', true);
    }
}

async function refreshAll() {
    try {
        const [statsRes, usersRes] = await Promise.all([
            authFetch(`${ADMIN_API_URL}/stats`),
            authFetch(`${ADMIN_API_URL}/users`)
        ]);

        if (statsRes.status === 403 || usersRes.status === 403) {
            window.location.replace('index.html');
            return;
        }

        if (!statsRes.ok || !usersRes.ok) {
            throw new Error('Failed to load admin data.');
        }

        cachedStats = await statsRes.json();
        cachedUsers = await usersRes.json();

        renderStats(cachedStats);
        renderUsers();
    } catch {
        setEmptyMessage('Unable to load admin panel data right now.');
    }
}

async function initAdminPage() {
    const user = await verifySession();
    if (!user || !user.isAdmin) {
        window.location.replace('index.html');
        return;
    }

    const searchInput = document.getElementById('adminSearchInput');
    if (searchInput) {
        searchInput.addEventListener('input', renderUsers);
    }

    setEmptyMessage('Loading admin data...');
    await refreshAll();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminPage, { once: true });
} else {
    initAdminPage();
}
