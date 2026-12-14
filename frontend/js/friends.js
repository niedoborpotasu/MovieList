import { API_ENDPOINTS } from './config.js';
import { authFetch, getCurrentUser } from './auth.js';
import './header.js';
import { setGridStatus } from './cards.js';
import { showConfirmModal } from './confirm-modal.js';

const FRIENDS_API_URL = API_ENDPOINTS.friends;
const GROUP_RECS_API_URL = `${API_ENDPOINTS.recommendations}/group`;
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

// Watch Together state
const wtSelectedFriendIds = new Set();
const wtAllowRewatchIds = new Set();
let wtMediaType = 'all';
let wtPage = 1;
let wtAbortController = null;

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

function updateWatchTogetherSubmitButton() {
    const btn = document.getElementById('wtFindPicksBtn');
    if (!btn) return;
    const count = wtSelectedFriendIds.size;
    btn.disabled = count === 0;
    btn.textContent = count === 0
        ? 'Select at least 1 friend'
        : `Find Group Picks (${count + 1} viewers)`;
}

function createParticipantRow({ userId, username, avatarUrl, subtitle, isCurrentUser, isPrivate, isSelected, allowRewatch }) {
    const row = document.createElement('div');
    row.className = `wt-participant-row${isSelected ? ' is-selected' : ''}${isPrivate ? ' is-disabled' : ''}`;

    const mainLabel = document.createElement('label');
    mainLabel.className = 'wt-participant-main';

    const selectCheckbox = document.createElement('input');
    selectCheckbox.type = 'checkbox';
    selectCheckbox.className = 'wt-select-checkbox';
    selectCheckbox.checked = isSelected;
    selectCheckbox.disabled = isCurrentUser || isPrivate;

    if (!isCurrentUser && !isPrivate) {
        selectCheckbox.addEventListener('change', () => {
            if (selectCheckbox.checked) {
                if (wtSelectedFriendIds.size >= 10) {
                    selectCheckbox.checked = false;
                    showStatusMessage('You can select up to 10 friends at a time.', true);
                    return;
                }
                wtSelectedFriendIds.add(userId);
            } else {
                wtSelectedFriendIds.delete(userId);
                wtAllowRewatchIds.delete(userId);
            }
            renderWatchTogetherParticipants();
        });
    }

    const avatar = document.createElement('img');
    avatar.src = avatarUrl || 'img/user_pfp.png';
    avatar.alt = username;
    avatar.className = 'wt-participant-avatar';

    const info = document.createElement('div');
    info.className = 'wt-participant-info';

    const nameRow = document.createElement('div');
    nameRow.className = 'wt-participant-name-row';

    const nameEl = document.createElement('span');
    nameEl.className = 'wt-participant-name';
    nameEl.textContent = username;
    nameRow.appendChild(nameEl);

    if (isCurrentUser) {
        const youBadge = document.createElement('span');
        youBadge.className = 'friend-tag is-accent';
        youBadge.textContent = 'You';
        nameRow.appendChild(youBadge);
    } else if (isPrivate) {
        const privateBadge = document.createElement('span');
        privateBadge.className = 'friend-tag';
        privateBadge.textContent = 'Private ranking';
        nameRow.appendChild(privateBadge);
    }

    const subEl = document.createElement('span');
    subEl.className = 'wt-participant-sub';
    subEl.textContent = subtitle;

    info.append(nameRow, subEl);
    mainLabel.append(selectCheckbox, avatar, info);
    row.appendChild(mainLabel);

    if (!isPrivate) {
        const rewatchLabel = document.createElement('label');
        rewatchLabel.className = `wt-rewatch-toggle${allowRewatch ? ' active' : ''}${!isSelected ? ' is-muted' : ''}`;
        rewatchLabel.title = 'Allow recommending titles this person has already watched and liked';

        const rewatchCheckbox = document.createElement('input');
        rewatchCheckbox.type = 'checkbox';
        rewatchCheckbox.checked = allowRewatch;
        rewatchCheckbox.disabled = !isSelected;

        rewatchCheckbox.addEventListener('change', () => {
            if (rewatchCheckbox.checked) {
                wtAllowRewatchIds.add(userId);
            } else {
                wtAllowRewatchIds.delete(userId);
            }
            rewatchLabel.classList.toggle('active', rewatchCheckbox.checked);
        });

        const rewatchText = document.createElement('span');
        rewatchText.textContent = 'Open to rewatch';

        rewatchLabel.append(rewatchCheckbox, rewatchText);
        row.appendChild(rewatchLabel);
    }

    return row;
}

function renderWatchTogetherParticipants() {
    const container = document.getElementById('wtParticipantsList');
    if (!container) return;

    const currentUser = getCurrentUser();
    const searchInput = document.getElementById('friendsSearchInput');
    const filterVal = searchInput ? searchInput.value.toLowerCase().trim() : '';

    // Prune any selected friend IDs no longer in cachedFriends
    const validFriendSet = new Set(
        cachedFriends.filter((f) => f.canViewRanking).map((f) => f.userId)
    );
    for (const id of [...wtSelectedFriendIds]) {
        if (!validFriendSet.has(id)) {
            wtSelectedFriendIds.delete(id);
            wtAllowRewatchIds.delete(id);
        }
    }

    const rows = [];
    if (currentUser) {
        rows.push(createParticipantRow({
            userId: currentUser.id,
            username: currentUser.username || 'You',
            avatarUrl: currentUser.avatarUrl,
            subtitle: 'Always included in group picks',
            isCurrentUser: true,
            isPrivate: false,
            isSelected: true,
            allowRewatch: wtAllowRewatchIds.has(currentUser.id)
        }));
    }

    const sortedFriends = [...cachedFriends]
        .filter((f) => !filterVal || f.username.toLowerCase().includes(filterVal))
        .sort((a, b) => {
            if (a.canViewRanking !== b.canViewRanking) return a.canViewRanking ? -1 : 1;
            return a.username.localeCompare(b.username, undefined, { sensitivity: 'base' });
        });

    for (const friend of sortedFriends) {
        const isPrivate = !friend.canViewRanking;
        const isSelected = !isPrivate && wtSelectedFriendIds.has(friend.userId);
        rows.push(createParticipantRow({
            userId: friend.userId,
            username: friend.username,
            avatarUrl: friend.avatarUrl,
            subtitle: isPrivate
                ? 'Private ranking — cannot be included in group matching'
                : `${friend.totalTitlesCount} titles • ${friend.mutualTitlesCount} mutual`,
            isCurrentUser: false,
            isPrivate,
            isSelected,
            allowRewatch: isSelected && wtAllowRewatchIds.has(friend.userId)
        }));
    }

    container.replaceChildren(...rows);

    if (cachedFriends.length === 0) {
        const emptyNote = document.createElement('p');
        emptyNote.className = 'wt-empty-friends';
        emptyNote.textContent = 'Add friends in the "Find Users" tab first to generate group movie night picks.';
        container.appendChild(emptyNote);
    }

    updateWatchTogetherSubmitButton();
}

function createGroupRecommendationCard(item) {
    const isSeries = (item.mediaType || '').toLowerCase() === 'series';
    const title = item.title || (isSeries ? 'Series' : 'Movie');
    const year = item.year ? String(item.year) : 'N/A';
    const posterSrc = item.poster
        ? item.poster
        : `https://placehold.co/500x750/2D3354/D8E3ED?text=${encodeURIComponent(title)}`;

    const hasHoverScore = item.source === 'ml'
        && item.predictedRating !== null
        && item.predictedRating !== undefined;

    const card = document.createElement('a');
    card.className = `movie-card recommendation-card wt-rec-card${hasHoverScore ? ' has-ml-badge' : ''}`;
    card.href = `${isSeries ? 'series-details.html' : 'movie-details.html'}?id=${encodeURIComponent(item.tmdbId)}`;
    card.dataset.id = item.tmdbId;

    const img = document.createElement('img');
    img.src = posterSrc;
    img.alt = title;

    const toWatchList = Array.isArray(item.toWatchFor) ? item.toWatchFor : [];
    const rewatchList = Array.isArray(item.rewatchFor) ? item.rewatchFor : [];

    let topBadges = null;
    if (toWatchList.length > 0 || rewatchList.length > 0) {
        topBadges = document.createElement('div');
        topBadges.className = 'wt-card-top-badges';

        if (toWatchList.length > 0) {
            const wlBadge = document.createElement('span');
            wlBadge.className = 'wt-mini-badge is-watchlist';
            wlBadge.textContent = toWatchList.length > 1
                ? `Watchlist (${toWatchList.length})`
                : `Watchlist: ${toWatchList[0]}`;
            topBadges.appendChild(wlBadge);
        }

        if (rewatchList.length > 0) {
            const rwBadge = document.createElement('span');
            rwBadge.className = 'wt-mini-badge is-rewatch';
            rwBadge.textContent = rewatchList.length > 1
                ? `Rewatch (${rewatchList.length})`
                : `Rewatch: ${rewatchList[0]}`;
            topBadges.appendChild(rwBadge);
        }
    }

    const reasonBadge = document.createElement('span');
    let sourceClass = 'is-popular';
    if (item.source === 'ml') {
        const tierSuffix = item.matchTier ? ` is-ml-${item.matchTier}` : '';
        sourceClass = `is-ml${tierSuffix}`;
    } else if (item.source === 'tmdb') {
        sourceClass = 'is-tmdb';
    }
    reasonBadge.className = `rec-reason-badge ${sourceClass}${hasHoverScore ? ' has-hover-score' : ''}`;
    reasonBadge.title = item.reason || 'Recommended';

    if (hasHoverScore) {
        const defaultText = document.createElement('span');
        defaultText.className = 'rec-badge-default';
        defaultText.textContent = item.reason || 'Recommended';

        const hoverText = document.createElement('span');
        hoverText.className = 'rec-badge-hover';
        hoverText.textContent = `~${Number(item.predictedRating).toFixed(1)}/10`;

        reasonBadge.append(defaultText, hoverText);
    } else {
        reasonBadge.textContent = item.reason || 'Recommended';
    }

    const overlay = document.createElement('div');
    overlay.className = 'movie-overlay';

    const overlayTop = document.createElement('div');
    overlayTop.className = 'overlay-top';

    const votesEl = document.createElement('span');
    votesEl.className = 'movie-votes';
    if (item.voteCount !== null && item.voteCount !== undefined) {
        votesEl.textContent = `${Number(item.voteCount).toLocaleString()} votes`;
    } else {
        votesEl.textContent = item.category || (isSeries ? 'Series' : 'Movie');
    }

    const ratingEl = document.createElement('span');
    ratingEl.className = 'movie-rating';
    if (item.voteAverage !== null && item.voteAverage !== undefined) {
        ratingEl.textContent = `${Number(item.voteAverage).toFixed(1)}/10`;
    } else {
        ratingEl.textContent = 'N/A';
    }

    overlayTop.append(votesEl, ratingEl);

    const overlayBottom = document.createElement('div');
    overlayBottom.className = 'overlay-bottom';

    const h3 = document.createElement('h3');
    h3.textContent = title;

    const yearEl = document.createElement('span');
    yearEl.className = 'movie-year';
    yearEl.textContent = year;

    overlayBottom.append(h3, yearEl);

    if (item.reason && item.source === 'tmdb') {
        const reasonEl = document.createElement('span');
        reasonEl.className = 'rec-overlay-reason';
        reasonEl.textContent = item.reason;
        overlayBottom.appendChild(reasonEl);
    }

    if (toWatchList.length > 0) {
        const wlLine = document.createElement('span');
        wlLine.className = 'wt-overlay-meta is-watchlist';
        wlLine.textContent = `Watchlist: ${toWatchList.join(', ')}`;
        overlayBottom.appendChild(wlLine);
    }

    if (rewatchList.length > 0) {
        const rwLine = document.createElement('span');
        rwLine.className = 'wt-overlay-meta is-rewatch';
        rwLine.textContent = `OK to rewatch: ${rewatchList.join(', ')}`;
        overlayBottom.appendChild(rwLine);
    }

    overlay.append(overlayTop, overlayBottom);
    if (topBadges) {
        card.append(img, topBadges, reasonBadge, overlay);
    } else {
        card.append(img, reasonBadge, overlay);
    }

    return card;
}

async function fetchGroupRecommendations(isAppend = false, forceRefresh = false) {
    if (wtSelectedFriendIds.size === 0) {
        showStatusMessage('Select at least one friend first.', true);
        return;
    }

    const resultsArea = document.getElementById('wtResultsArea');
    const grid = document.getElementById('wtResultsGrid');
    const modeBadge = document.getElementById('wtModeBadge');
    const hintText = document.getElementById('wtHintText');
    const loadMoreBtn = document.getElementById('wtLoadMoreBtn');
    const findBtn = document.getElementById('wtFindPicksBtn');
    const refreshBtn = document.getElementById('wtRefreshBtn');

    if (!grid || !resultsArea) return;

    resultsArea.classList.remove('is-hidden');

    if (isAppend) {
        wtPage++;
        if (loadMoreBtn) loadMoreBtn.disabled = true;
    } else {
        wtPage = 1;
        setGridStatus(grid, 'Finding the best group picks...');
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    }

    if (findBtn) findBtn.disabled = true;
    if (refreshBtn) refreshBtn.disabled = true;

    if (wtAbortController) {
        wtAbortController.abort();
    }
    wtAbortController = new AbortController();

    try {
        const res = await authFetch(GROUP_RECS_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: wtAbortController.signal,
            body: JSON.stringify({
                friendIds: Array.from(wtSelectedFriendIds),
                allowRewatchUserIds: Array.from(wtAllowRewatchIds),
                mediaType: wtMediaType,
                page: wtPage,
                pageSize: PAGE_SIZE,
                refresh: forceRefresh
            })
        });

        if (!res.ok) {
            const errText = await res.text();
            throw new Error(errText || 'Failed to generate group recommendations.');
        }

        const data = await res.json();
        const items = Array.isArray(data.items) ? data.items : [];

        if (!isAppend) {
            if (modeBadge) {
                modeBadge.textContent = data.modeLabel || 'Group Picks';
                modeBadge.className = `rec-mode-badge mode-${data.mode || 'cold-start'}`;
                modeBadge.classList.remove('is-hidden');
            }

            if (hintText) {
                if (data.hint) {
                    hintText.textContent = data.hint;
                    hintText.classList.remove('is-hidden');
                } else {
                    hintText.classList.add('is-hidden');
                }
            }
        }

        if (!isAppend && items.length === 0) {
            setGridStatus(grid, 'No matching unseen titles found for this group. Try allowing rewatches for some viewers!');
            if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
            return;
        }

        const cards = items.map(createGroupRecommendationCard);
        if (isAppend) {
            grid.append(...cards);
        } else {
            grid.replaceChildren(...cards);
        }

        if (loadMoreBtn) {
            loadMoreBtn.classList.toggle('is-hidden', !data.hasMore);
        }
    } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (!isAppend) {
            setGridStatus(grid, err.message || 'Unable to load group recommendations right now.');
        }
        if (loadMoreBtn) loadMoreBtn.classList.add('is-hidden');
    } finally {
        updateWatchTogetherSubmitButton();
        if (refreshBtn) refreshBtn.disabled = false;
        if (loadMoreBtn) loadMoreBtn.disabled = false;
    }
}

function renderActiveTab() {
    if (activeTab === 'friends') {
        renderFriendsTab();
    } else if (activeTab === 'requests') {
        renderRequestsTab();
    } else if (activeTab === 'watch-together') {
        renderWatchTogetherParticipants();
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

    const friendsListSection = document.getElementById('friendsListSection');
    const watchTogetherSection = document.getElementById('watchTogetherSection');
    const isWatchTogether = tabName === 'watch-together';

    if (friendsListSection) friendsListSection.classList.toggle('is-hidden', isWatchTogether);
    if (watchTogetherSection) watchTogetherSection.classList.toggle('is-hidden', !isWatchTogether);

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
            } else if (activeTab === 'watch-together') {
                renderWatchTogetherParticipants();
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

    const wtMediaButtons = document.querySelectorAll('.wt-media-btn');
    for (const btn of wtMediaButtons) {
        btn.addEventListener('click', () => {
            wtMediaType = btn.dataset.mediaType || 'all';
            for (const b of wtMediaButtons) {
                b.classList.toggle('active', b === btn);
            }
        });
    }

    const wtFindPicksBtn = document.getElementById('wtFindPicksBtn');
    if (wtFindPicksBtn) {
        wtFindPicksBtn.addEventListener('click', () => fetchGroupRecommendations(false, false));
    }

    const wtRefreshBtn = document.getElementById('wtRefreshBtn');
    if (wtRefreshBtn) {
        wtRefreshBtn.addEventListener('click', () => fetchGroupRecommendations(false, true));
    }

    const wtLoadMoreBtn = document.getElementById('wtLoadMoreBtn');
    if (wtLoadMoreBtn) {
        wtLoadMoreBtn.addEventListener('click', () => fetchGroupRecommendations(true, false));
    }

    setEmptyMessage('Loading friends...');
    refreshAllData();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFriendsPage, { once: true });
} else {
    initFriendsPage();
}
