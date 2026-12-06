import { API_ENDPOINTS } from './config.js';
import { authFetch } from './auth.js';
import './header.js';
import { showConfirmModal } from './confirm-modal.js';

const FRIENDS_API_URL = API_ENDPOINTS.friends;
const PAGE_SIZE = 10;

let activeTab = 'friends';
let cachedFriends = [];
let cachedRequests = [];
let searchResults = [];
let friendsVisibleCount = PAGE_SIZE;
let searchPage = 1;
let searchTotalPages = 1;
let searchAbortController = null;
let statusTimeout = null;

function formatVisibilityLabel(visibility) {
    switch (visibility) {
        case 'Private': return 'Private ranking';
        case 'Public': return 'Public ranking';
        default: return 'Friends-only ranking';
    }
}

function showStatusMessage(text, isError = false) {
    const el = document.getElementById('friendsStatusMsg');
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
    const grid = document.getElementById('friendsGrid');
    const emptyEl = document.getElementById('noFriendsFound');
    if (grid) grid.replaceChildren();
    if (emptyEl) {
        emptyEl.textContent = text;
        emptyEl.classList.remove('is-hidden');
    }
}

function clearEmptyMessage() {
    const emptyEl = document.getElementById('noFriendsFound');
    if (emptyEl) {
        emptyEl.textContent = '';
        emptyEl.classList.add('is-hidden');
    }
}

function updateCounts() {
    const friendsCountEl = document.getElementById('friendsCount');
    const requestsCountEl = document.getElementById('requestsCount');

    if (friendsCountEl) friendsCountEl.textContent = String(cachedFriends.length);
    if (requestsCountEl) {
        const incomingCount = cachedRequests.filter((r) => r.direction === 'Incoming').length;
        requestsCountEl.textContent = String(incomingCount);
    }
}

function createActionButton(text, className, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = text;
    btn.addEventListener('click', onClick);
    return btn;
}

function createProfileLink(userId, label = 'Show Profile') {
    const link = document.createElement('a');
    link.href = `user.html?id=${encodeURIComponent(userId)}`;
    link.className = 'btn-primary';
    link.textContent = label;
    return link;
}

function buildBaseCard({ username, bio, avatarUrl, tagText, tagClass, metaItems, actions }) {
    const card = document.createElement('div');
    card.className = 'friend-card-full';

    const avatar = document.createElement('img');
    avatar.src = avatarUrl || 'img/user_pfp.png';
    avatar.className = 'friend-avatar-lg';
    avatar.alt = username;

    const details = document.createElement('div');
    details.className = 'friend-details';

    const titleRow = document.createElement('div');
    titleRow.className = 'friend-title-row';

    const h3 = document.createElement('h3');
    h3.textContent = username;
    titleRow.appendChild(h3);

    if (tagText) {
        const tag = document.createElement('span');
        tag.className = `friend-tag ${tagClass || ''}`.trim();
        tag.textContent = tagText;
        titleRow.appendChild(tag);
    }

    details.appendChild(titleRow);

    const bioP = document.createElement('p');
    bioP.className = 'friend-bio';
    bioP.textContent = bio && bio.trim() ? bio : 'No bio yet.';
    details.appendChild(bioP);

    if (metaItems && metaItems.length > 0) {
        const metaDiv = document.createElement('div');
        metaDiv.className = 'friend-meta';
        for (const text of metaItems) {
            const span = document.createElement('span');
            span.textContent = text;
            metaDiv.appendChild(span);
        }
        details.appendChild(metaDiv);
    }

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'friend-card-actions';
    for (const actionEl of actions) {
        actionsDiv.appendChild(actionEl);
    }

    card.append(avatar, details, actionsDiv);
    return card;
}

async function sendFriendRequest(targetUserId) {
    try {
        const res = await authFetch(`${FRIENDS_API_URL}/request/${targetUserId}`, {
            method: 'POST'
        });
        if (!res.ok) {
            const err = await res.text();
            throw new Error(err || 'Could not send friend request.');
        }
        const data = await res.json();
        showStatusMessage(data.status === 'Friends' ? 'You are now friends!' : 'Friend request sent!');
        await refreshAllData();
    } catch (err) {
        showStatusMessage(err.message || 'Could not send friend request.', true);
    }
}

async function acceptFriendRequest(friendshipId) {
    try {
        const res = await authFetch(`${FRIENDS_API_URL}/accept/${friendshipId}`, {
            method: 'POST'
        });
        if (!res.ok) {
            const err = await res.text();
            throw new Error(err || 'Could not accept friend request.');
        }
        showStatusMessage('Friend request accepted!');
        await refreshAllData();
    } catch (err) {
        showStatusMessage(err.message || 'Could not accept friend request.', true);
    }
}

async function removeFriendship(friendshipId, confirmOptions, successText) {
    if (confirmOptions) {
        const confirmed = await showConfirmModal(confirmOptions);
        if (!confirmed) {
            return;
        }
    }

    try {
        const res = await authFetch(`${FRIENDS_API_URL}/${friendshipId}`, {
            method: 'DELETE'
        });
        if (!res.ok) {
            const err = await res.text();
            throw new Error(err || 'Action failed.');
        }
        showStatusMessage(successText);
        await refreshAllData();
    } catch (err) {
        showStatusMessage(err.message || 'Action failed.', true);
    }
}

function updateLoadMoreButton(hasMore, label) {
    const btn = document.getElementById('friendsLoadMoreBtn');
    if (!btn) return;
    if (label) btn.textContent = label;
    btn.classList.toggle('is-hidden', !hasMore);
}

function renderFriendsTab() {
    const grid = document.getElementById('friendsGrid');
    const searchInput = document.getElementById('friendsSearchInput');
    if (!grid) return;

    const filterVal = searchInput ? searchInput.value.toLowerCase().trim() : '';
    const list = cachedFriends
        .filter((f) => {
            if (!filterVal) return true;
            return f.username.toLowerCase().includes(filterVal)
                || (f.bio && f.bio.toLowerCase().includes(filterVal));
        })
        .sort((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }));

    if (list.length === 0) {
        updateLoadMoreButton(false);
        setEmptyMessage(
            cachedFriends.length === 0
                ? 'You have no friends yet. Open the "Find Users" tab to add someone!'
                : 'No friends match your search.'
        );
        return;
    }

    clearEmptyMessage();
    const visibleSlice = list.slice(0, friendsVisibleCount);
    const cards = visibleSlice.map((friend) => {
        const metaItems = [formatVisibilityLabel(friend.rankingVisibility)];
        if (friend.canViewRanking) {
            metaItems.push(`${friend.totalTitlesCount} titles in ranking`);
            metaItems.push(`${friend.mutualTitlesCount} mutual titles`);
        }

        const actions = [
            createProfileLink(friend.userId, 'Show Profile'),
            createActionButton('Remove', 'btn-danger', () =>
                removeFriendship(
                    friend.friendshipId,
                    {
                        title: 'Remove friend',
                        message: `Are you sure you want to remove ${friend.username} from your friends?`,
                        confirmText: 'Remove',
                        danger: true
                    },
                    'Friend removed.'
                )
            )
        ];

        return buildBaseCard({
            username: friend.username,
            bio: friend.bio,
            avatarUrl: friend.avatarUrl,
            tagText: 'Friend',
            metaItems,
            actions
        });
    });

    grid.replaceChildren(...cards);
    updateLoadMoreButton(friendsVisibleCount < list.length, 'Load more friends');
}

function renderRequestsTab() {
    const grid = document.getElementById('friendsGrid');
    if (!grid) return;

    updateLoadMoreButton(false);

    if (cachedRequests.length === 0) {
        setEmptyMessage('No pending friend requests.');
        return;
    }

    clearEmptyMessage();
    grid.replaceChildren();

    const incoming = cachedRequests.filter((r) => r.direction === 'Incoming');
    const outgoing = cachedRequests.filter((r) => r.direction === 'Outgoing');

    if (incoming.length > 0) {
        const heading = document.createElement('h2');
        heading.className = 'requests-group-title';
        heading.textContent = `Incoming requests (${incoming.length})`;
        grid.appendChild(heading);

        for (const req of incoming) {
            const card = buildBaseCard({
                username: req.username,
                bio: req.bio,
                avatarUrl: req.avatarUrl,
                tagText: 'Incoming',
                tagClass: 'is-accent',
                metaItems: [`Sent on ${new Date(req.createdAt).toLocaleDateString()}`],
                actions: [
                    createActionButton('Accept', 'btn-accent', () => acceptFriendRequest(req.friendshipId)),
                    createActionButton('Decline', 'btn-secondary', () =>
                        removeFriendship(req.friendshipId, null, 'Friend request declined.')
                    )
                ]
            });
            grid.appendChild(card);
        }
    }

    if (outgoing.length > 0) {
        const heading = document.createElement('h2');
        heading.className = 'requests-group-title';
        heading.textContent = `Sent requests (${outgoing.length})`;
        grid.appendChild(heading);

        for (const req of outgoing) {
            const card = buildBaseCard({
                username: req.username,
                bio: req.bio,
                avatarUrl: req.avatarUrl,
                tagText: 'Pending',
                metaItems: [`Sent on ${new Date(req.createdAt).toLocaleDateString()}`],
                actions: [
                    createProfileLink(req.userId, 'Show Profile'),
                    createActionButton('Cancel', 'btn-secondary', () =>
                        removeFriendship(req.friendshipId, null, 'Friend request cancelled.')
                    )
                ]
            });
            grid.appendChild(card);
        }
    }
}

function renderSearchTab() {
    const grid = document.getElementById('friendsGrid');
    if (!grid) return;

    if (searchResults.length === 0) {
        updateLoadMoreButton(false);
        setEmptyMessage('No users found.');
        return;
    }

    clearEmptyMessage();
    const cards = searchResults.map((user) => {
        const metaItems = [formatVisibilityLabel(user.rankingVisibility)];
        if (user.canViewRanking) {
            metaItems.push(`${user.mutualTitlesCount} mutual titles`);
        }

        const actions = [
            createProfileLink(user.userId, 'Show Profile')
        ];

        let tagText = '';
        let tagClass = '';

        if (user.relationshipStatus === 'Friends') {
            tagText = 'Friend';
            actions.push(
                createActionButton('Remove', 'btn-danger', () =>
                    removeFriendship(
                        user.friendshipId,
                        {
                            title: 'Remove friend',
                            message: `Are you sure you want to remove ${user.username} from your friends?`,
                            confirmText: 'Remove',
                            danger: true
                        },
                        'Friend removed.'
                    )
                )
            );
        } else if (user.relationshipStatus === 'PendingSent') {
            tagText = 'Request Sent';
            actions.push(
                createActionButton('Cancel Request', 'btn-secondary', () =>
                    removeFriendship(user.friendshipId, null, 'Friend request cancelled.')
                )
            );
        } else if (user.relationshipStatus === 'PendingReceived') {
            tagText = 'Wants to be friends';
            tagClass = 'is-accent';
            actions.push(
                createActionButton('Accept Request', 'btn-accent', () => acceptFriendRequest(user.friendshipId))
            );
        } else {
            actions.push(
                createActionButton('Add Friend', 'btn-accent', () => sendFriendRequest(user.userId))
            );
        }

        return buildBaseCard({
            username: user.username,
            bio: user.bio,
            avatarUrl: user.avatarUrl,
            tagText,
            tagClass,
            metaItems,
            actions
        });
    });

    grid.replaceChildren(...cards);
    updateLoadMoreButton(searchPage < searchTotalPages, 'Load more users');
}

function renderActiveTab() {
    if (activeTab === 'friends') {
        renderFriendsTab();
    } else if (activeTab === 'requests') {
        renderRequestsTab();
    } else {
        renderSearchTab();
    }
}

async function loadFriends() {
    const res = await authFetch(FRIENDS_API_URL);
    if (!res.ok) throw new Error('Failed to load friends');
    cachedFriends = await res.json();
}

async function loadRequests() {
    const res = await authFetch(`${FRIENDS_API_URL}/requests`);
    if (!res.ok) throw new Error('Failed to load requests');
    cachedRequests = await res.json();
}

async function searchUsers(isAppend = false) {
    const searchInput = document.getElementById('friendsSearchInput');
    const query = searchInput ? searchInput.value.trim() : '';

    if (isAppend) {
        searchPage++;
    } else {
        searchPage = 1;
        searchResults = [];
        updateLoadMoreButton(false);
    }

    if (searchAbortController) {
        searchAbortController.abort();
    }
    searchAbortController = new AbortController();

    try {
        const params = new URLSearchParams();
        if (query) params.append('query', query);
        params.append('page', String(searchPage));
        params.append('pageSize', String(PAGE_SIZE));

        const res = await authFetch(`${FRIENDS_API_URL}/search?${params.toString()}`, {
            signal: searchAbortController.signal
        });
        if (!res.ok) throw new Error('Failed to search users');

        const data = await res.json();
        const pageItems = Array.isArray(data) ? data : (data.results || []);
        searchTotalPages = Array.isArray(data) ? 1 : (data.totalPages || 1);
        searchResults = isAppend ? [...searchResults, ...pageItems] : pageItems;

        if (activeTab === 'search') {
            renderSearchTab();
        }
    } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (activeTab === 'search' && !isAppend) {
            updateLoadMoreButton(false);
            setEmptyMessage('Unable to search users right now.');
        }
    }
}

async function refreshAllData() {
    try {
        await Promise.all([loadFriends(), loadRequests()]);
        updateCounts();
        if (activeTab === 'search') {
            await searchUsers(false);
        } else {
            renderActiveTab();
        }
    } catch {
        updateLoadMoreButton(false);
        setEmptyMessage('Unable to load friends right now. Please try again later.');
    }
}

function switchTab(tabName) {
    activeTab = tabName;
    friendsVisibleCount = PAGE_SIZE;

    const tabButtons = document.querySelectorAll('.friends-tab-btn');
    for (const btn of tabButtons) {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    }

    const searchInput = document.getElementById('friendsSearchInput');
    if (searchInput) {
        searchInput.placeholder = tabName === 'search'
            ? 'Search users by username...'
            : 'Filter friends by name...';
    }

    if (tabName === 'search') {
        updateLoadMoreButton(false);
        setEmptyMessage('Searching users...');
        searchUsers(false);
    } else {
        renderActiveTab();
    }
}

function initFriendsPage() {
    const tabButtons = document.querySelectorAll('.friends-tab-btn');
    for (const btn of tabButtons) {
        btn.addEventListener('click', () => {
            if (btn.dataset.tab) {
                switchTab(btn.dataset.tab);
            }
        });
    }

    const searchInput = document.getElementById('friendsSearchInput');
    let debounceTimer = null;
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            if (activeTab === 'search') {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => searchUsers(false), 300);
            } else if (activeTab === 'friends') {
                friendsVisibleCount = PAGE_SIZE;
                renderFriendsTab();
            }
        });
    }

    const loadMoreBtn = document.getElementById('friendsLoadMoreBtn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
            if (activeTab === 'search') {
                searchUsers(true);
            } else if (activeTab === 'friends') {
                friendsVisibleCount += PAGE_SIZE;
                renderFriendsTab();
            }
        });
    }

    setEmptyMessage('Loading friends...');
    refreshAllData();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFriendsPage, { once: true });
} else {
    initFriendsPage();
}
